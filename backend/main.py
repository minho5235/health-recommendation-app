from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel
from typing import List, Optional
from fastapi.middleware.cors import CORSMiddleware
from datetime import datetime, date, timedelta
from jose import JWTError, jwt
import bcrypt 
from sqlmodel import Field, Session, SQLModel, create_engine, select
import httpx
import json
import re 

# --- [보안 설정] ---
SECRET_KEY = "my_super_secret_key_change_this_in_production"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="token")

app = FastAPI()

# --- CORS ---
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- (1) DB 모델 ---
class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    username: str = Field(unique=True, index=True)
    hashed_password: str

class MealLog(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    description: str
    calories: float
    log_date: date = Field(index=True)
    log_time: Optional[str] = None # [신규] 시간 기록 (HH:MM)
    user_id: Optional[int] = Field(default=None, foreign_key="user.id")

class ExerciseLog(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    duration_minutes: float
    log_date: date = Field(index=True)
    log_time: Optional[str] = None # [신규] 시간 기록 (HH:MM)
    user_id: Optional[int] = Field(default=None, foreign_key="user.id")

# --- (2) Pydantic 모델 ---
class UserCreate(BaseModel):
    username: str
    password: str

class Token(BaseModel):
    access_token: str
    token_type: str

class MealBase(BaseModel):
    name: str
    description: str
    calories: float
    log_time: Optional[str] = None # [신규]

class ExerciseBase(BaseModel):
    name: str
    duration_minutes: float
    log_time: Optional[str] = None # [신규]

class MealCreate(MealBase):
    log_date: date

class ExerciseCreate(ExerciseBase):
    log_date: date

class MealUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    calories: Optional[float] = None
    log_date: Optional[date] = None
    log_time: Optional[str] = None # [신규]

class ExerciseUpdate(BaseModel):
    name: Optional[str] = None
    duration_minutes: Optional[float] = None
    log_date: Optional[date] = None
    log_time: Optional[str] = None # [신규]

class EstimateRequest(BaseModel):
    food_name: str

# --- (3) DB 설정 ---
sqlite_file_name = "database.db"
sqlite_url = f"sqlite:///{sqlite_file_name}"
engine = create_engine(sqlite_url, echo=True)

def create_db_and_tables():
    SQLModel.metadata.create_all(engine)

@app.on_event("startup")
def on_startup():
    create_db_and_tables()

def get_session():
    with Session(engine) as session:
        yield session

# --- (4) 보안 유틸리티 ---
def verify_password(plain_password, hashed_password):
    try:
        return bcrypt.checkpw(plain_password.encode('utf-8'), hashed_password.encode('utf-8'))
    except ValueError:
        return False

def get_password_hash(password):
    if len(password.encode('utf-8')) > 72:
        raise HTTPException(status_code=400, detail="Password is too long")
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None):
    to_encode = data.copy()
    expire = datetime.utcnow() + (expires_delta if expires_delta else timedelta(minutes=15))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

async def get_current_user(token: str = Depends(oauth2_scheme), session: Session = Depends(get_session)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str = payload.get("sub")
        if username is None: raise credentials_exception
    except JWTError:
        raise credentials_exception
    
    user = session.exec(select(User).where(User.username == username)).first()
    if user is None: raise credentials_exception
    return user

# --- (5) 인증 API ---
@app.post("/register", response_model=Token)
async def register(user: UserCreate, session: Session = Depends(get_session)):
    if session.exec(select(User).where(User.username == user.username)).first():
        raise HTTPException(status_code=400, detail="Username already registered")
    
    hashed_pw = get_password_hash(user.password)
    db_user = User(username=user.username, hashed_password=hashed_pw)
    session.add(db_user)
    session.commit()
    
    access_token_expires = timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    return {"access_token": create_access_token(data={"sub": user.username}, expires_delta=access_token_expires), "token_type": "bearer"}

@app.post("/token", response_model=Token)
async def login(form_data: OAuth2PasswordRequestForm = Depends(), session: Session = Depends(get_session)):
    user = session.exec(select(User).where(User.username == form_data.username)).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    access_token_expires = timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    return {"access_token": create_access_token(data={"sub": user.username}, expires_delta=access_token_expires), "token_type": "bearer"}

# --- (6) 기능 API ---
@app.post("/logs/meal", response_model=MealLog)
async def add_meal(meal: MealCreate, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    db_meal = MealLog.model_validate(meal, update={"user_id": user.id})
    session.add(db_meal)
    session.commit()
    session.refresh(db_meal)
    return db_meal

@app.post("/logs/exercise", response_model=ExerciseLog)
async def add_exercise(ex: ExerciseCreate, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    db_ex = ExerciseLog.model_validate(ex, update={"user_id": user.id})
    session.add(db_ex)
    session.commit()
    session.refresh(db_ex)
    return db_ex

@app.get("/logs/meals/{log_date}", response_model=List[MealLog])
async def get_meals(log_date: date, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    # [수정] 시간 순서대로 정렬 (log_time)
    return session.exec(select(MealLog).where(MealLog.log_date == log_date, MealLog.user_id == user.id).order_by(MealLog.log_time)).all()

@app.get("/logs/exercises/{log_date}", response_model=List[ExerciseLog])
async def get_exercises(log_date: date, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    return session.exec(select(ExerciseLog).where(ExerciseLog.log_date == log_date, ExerciseLog.user_id == user.id).order_by(ExerciseLog.log_time)).all()

@app.put("/logs/meal/{mid}", response_model=MealLog)
async def update_meal(mid: int, update: MealUpdate, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    db_meal = session.get(MealLog, mid)
    if not db_meal or db_meal.user_id != user.id: raise HTTPException(status_code=404)
    for k, v in update.model_dump(exclude_unset=True).items(): setattr(db_meal, k, v)
    session.add(db_meal)
    session.commit()
    session.refresh(db_meal)
    return db_meal

@app.put("/logs/exercise/{eid}", response_model=ExerciseLog)
async def update_exercise(eid: int, update: ExerciseUpdate, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    db_ex = session.get(ExerciseLog, eid)
    if not db_ex or db_ex.user_id != user.id: raise HTTPException(status_code=404)
    for k, v in update.model_dump(exclude_unset=True).items(): setattr(db_ex, k, v)
    session.add(db_ex)
    session.commit()
    session.refresh(db_ex)
    return db_ex

@app.delete("/logs/meal/{mid}")
async def delete_meal(mid: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    db_meal = session.get(MealLog, mid)
    if not db_meal or db_meal.user_id != user.id: raise HTTPException(status_code=404)
    session.delete(db_meal)
    session.commit()
    return {"ok": True}

@app.delete("/logs/exercise/{eid}")
async def delete_exercise(eid: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    db_ex = session.get(ExerciseLog, eid)
    if not db_ex or db_ex.user_id != user.id: raise HTTPException(status_code=404)
    session.delete(db_ex)
    session.commit()
    return {"ok": True}


# --- (7) 칼로리 추정 API ---
@app.post("/estimate/calories")
async def estimate_calories(req: EstimateRequest, user: User = Depends(get_current_user)):
    ollama_api_url = "http://localhost:11434/api/generate"
    
    prompt = f"""
    Task: Estimate the calories (kcal) for 1 serving of "{req.food_name}".
    Constraint: Output ONLY the numeric integer. Do not write 'kcal', 'calories', or any text.
    """
    
    payload = {"model": "deepseek-r1:8b", "prompt": prompt, "stream": False}
    
    async with httpx.AsyncClient() as client:
        try:
            response = await client.post(ollama_api_url, json=payload, timeout=500.0)
            if response.status_code != 200: 
                raise HTTPException(status_code=500, detail="Ollama Error")
            
            response_text = response.json().get("response", "")
            clean_text = re.sub(r'<think>.*?</think>', '', response_text, flags=re.DOTALL)
            numbers = re.findall(r'\d+', clean_text)
            
            if numbers:
                return {"calories": int(max(map(int, numbers)))}
            else:
                return {"calories": 0}

        except Exception as e:
            print(f"Estimation Error: {e}")
            return {"calories": 0}

# --- (8) Ollama (채팅) ---
async def stream_ollama_response(prompt: str, websocket: WebSocket, token: str):
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username = payload.get("sub")
        if not username: raise Exception
    except:
        await websocket.send_text("Error: 인증 실패")
        return

    today = datetime.now().date()
    seven_days_ago = today - timedelta(days=7)
    
    recent_meals_str = "최근 기록 없음"
    recent_exercises_str = "최근 기록 없음"

    try:
        with Session(engine) as session:
            user = session.exec(select(User).where(User.username == username)).first()
            if user:
                meals = session.exec(select(MealLog).where(MealLog.log_date >= seven_days_ago, MealLog.user_id == user.id).order_by(MealLog.log_date.desc(), MealLog.log_time.desc()).limit(20)).all()
                if meals: 
                    # [수정] 시간 정보도 AI에게 제공 (2023-11-19 12:30)
                    recent_meals_str = "\n".join([f"- [{m.log_date} {m.log_time or ''}] {m.name} ({m.calories} kcal)" for m in meals])
                
                exs = session.exec(select(ExerciseLog).where(ExerciseLog.log_date >= seven_days_ago, ExerciseLog.user_id == user.id).order_by(ExerciseLog.log_date.desc(), ExerciseLog.log_time.desc()).limit(20)).all()
                if exs: 
                    recent_exercises_str = "\n".join([f"- [{ex.log_date} {ex.log_time or ''}] {ex.name} ({ex.duration_minutes} min)" for ex in exs])
    except: pass

    system_prompt = f"""
    당신은 {username}님의 건강을 책임지는 전문적이고 친절한 'AI 웰니스 코치'입니다.
    단순히 대화만 하는 것이 아니라, 아래 제공된 사용자의 [최근 7일간의 기록]을 철저히 분석하여 조언해야 합니다.

    [최근 7일간의 데이터]
    1. 식단 기록:
    {recent_meals_str}
    
    2. 운동 기록:
    {recent_exercises_str}

    [답변 가이드라인]
    - 식사/운동 시간 정보가 있다면(예: 밤 늦게 먹음, 아침 운동 등) 이를 언급하며 구체적인 조언을 해주세요.
    - 최근 식습관과 운동 패턴의 '흐름'을 분석하세요.
    - 말투는 항상 격려하듯 부드럽게 하세요.
    - 사용자가 질문하면 위 기록을 근거로 답변하세요.
    """
    
    final_prompt = f"{system_prompt}\n\n[사용자 질문]\n{prompt}\n\n[AI 코치 답변]\n"
    
    ollama_api_url = "http://localhost:11434/api/generate"
    payload = {"model": "deepseek-r1:8b", "prompt": final_prompt, "stream": True}
    
    async with httpx.AsyncClient() as client:
        try:
            async with client.stream("POST", ollama_api_url, json=payload, timeout=None) as response:
                if response.status_code >= 400:
                    await response.aread()
                    await websocket.send_text(f"Ollama Error: {response.status_code}")
                    return
                async for chunk in response.aiter_bytes():
                    buffer = chunk.decode('utf-8')
                    while '\n' in buffer:
                        line, buffer = buffer.split('\n', 1)
                        if line:
                            try:
                                data = json.loads(line)
                                if data.get("response"): await websocket.send_text(data["response"])
                            except: pass
        except Exception as e:
            await websocket.send_text(f"Stream Error: {e}")

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str):
    await websocket.accept()
    try:
        while True:
            data = await websocket.receive_text()
            await stream_ollama_response(data, websocket, token)
    except WebSocketDisconnect:
        print("Client disconnected")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)