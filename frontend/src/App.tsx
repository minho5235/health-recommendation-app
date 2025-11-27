import React, { useState, useEffect } from 'react';
import axios from 'axios';
import './App.css';
import Chat from './Chat';

interface Meal {
  id: number;
  name: string;
  description: string;
  calories: number;
  log_date: string;
  log_time?: string; // [신규] 시간 필드
}

interface Exercise {
  id: number;
  name: string;
  duration_minutes: number;
  log_date: string;
  log_time?: string; // [신규] 시간 필드
}

type Tab = 'health' | 'chat';

const getISODateString = (date: Date): string => {
  return date.toISOString().split('T')[0];
};

// 현재 시간(HH:MM) 문자열 반환 함수
const getCurrentTimeString = (): string => {
  const now = new Date();
  return now.toTimeString().slice(0, 5);
};

function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [activeTab, setActiveTab] = useState<Tab>('health');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoginView, setIsLoginView] = useState(true);

  const logout = () => {
    setToken(null);
    localStorage.removeItem('token');
    setUsername('');
    setPassword('');
  };

  const handleAuth = async () => {
    try {
      const formData = new URLSearchParams();
      formData.append('username', username);
      formData.append('password', password);

      let response;
      if (isLoginView) {
        response = await axios.post('/token', formData, {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
      } else {
        response = await axios.post('/register', { username, password });
      }

      const accessToken = response.data.access_token;
      setToken(accessToken);
      localStorage.setItem('token', accessToken);
      alert(isLoginView ? "로그인 성공!" : "회원가입 및 로그인 성공!");
    } catch (error) {
      console.error(error);
      alert("실패! 아이디/비번을 확인하세요.");
    }
  };

  if (!token) {
    return (
      <div className="App auth-container">
        <h1>Health & AI Coach</h1>
        <div className="auth-card">
          <h2>{isLoginView ? '로그인' : '회원가입'}</h2>
          <input type="text" placeholder="Username" value={username} onChange={e => setUsername(e.target.value)} />
          <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} />
          <button onClick={handleAuth}>{isLoginView ? '로그인' : '회원가입'}</button>
          <p onClick={() => setIsLoginView(!isLoginView)} className="toggle-auth">
            {isLoginView ? "계정이 없나요? 회원가입" : "이미 계정이 있나요? 로그인"}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="App">
      <header className="App-header">
        <div className="header-left">
            <h1>Health & AI Coach</h1>
        </div>
        <nav>
          <button className={`tab-button ${activeTab === 'health' ? 'active' : ''}`} onClick={() => setActiveTab('health')}>Health</button>
          <button className={`tab-button ${activeTab === 'chat' ? 'active' : ''}`} onClick={() => setActiveTab('chat')}>Chat</button>
          <button className="logout-btn" onClick={logout}>Logout</button>
        </nav>
      </header>

      <main className="App-main">
        <div className={`tab-content ${activeTab === 'health' ? '' : 'hidden'}`}>
          <HealthTracker token={token} />
        </div>
        <div className={`tab-content ${activeTab === 'chat' ? '' : 'hidden'}`}>
          <Chat token={token} />
        </div>
      </main>
    </div>
  );
}

const HealthTracker: React.FC<{ token: string }> = ({ token }) => {
  const [diet, setDiet] = useState<Meal[]>([]);
  const [exercise, setExercise] = useState<Exercise[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(getISODateString(new Date()));

  // --- Form States ---
  const [mealName, setMealName] = useState('');
  const [mealCalories, setMealCalories] = useState('');
  const [mealTime, setMealTime] = useState(getCurrentTimeString()); // [신규] 식단 시간
  const [editingMealId, setEditingMealId] = useState<number | null>(null);
  const [isEstimating, setIsEstimating] = useState(false);

  const [exerciseName, setExerciseName] = useState('');
  const [exerciseDuration, setExerciseDuration] = useState('');
  const [exerciseTime, setExerciseTime] = useState(getCurrentTimeString()); // [신규] 운동 시간
  const [editingExerciseId, setEditingExerciseId] = useState<number | null>(null);

  const getAuthHeader = () => ({ headers: { Authorization: `Bearer ${token}` } });

  useEffect(() => {
    if (selectedDate) loadLogs();
  }, [selectedDate, token]);

  const loadLogs = async () => {
    try {
      const [m, e] = await Promise.all([
        axios.get(`/logs/meals/${selectedDate}`, getAuthHeader()),
        axios.get(`/logs/exercises/${selectedDate}`, getAuthHeader())
      ]);
      setDiet(m.data);
      setExercise(e.data);
    } catch (e) { console.error(e); }
  };

  const estimateCalories = async () => {
    if (!mealName) { alert("음식 이름을 먼저 입력해주세요!"); return; }
    setIsEstimating(true);
    try {
      const response = await axios.post('/estimate/calories', { food_name: mealName }, getAuthHeader());
      const estimated = response.data.calories;
      if (estimated > 0) setMealCalories(estimated.toString());
      else alert("칼로리를 찾을 수 없습니다. 직접 입력해주세요.");
    } catch (error) {
      console.error("Estimation failed:", error);
      alert("AI 서버 연결 실패.");
    } finally { setIsEstimating(false); }
  };


  const handleAddOrUpdateMeal = async () => {
    const calories = parseFloat(mealCalories);
    if (!mealName || calories <= 0) return;

    const mealData = {
      name: mealName,
      description: "", 
      calories: calories,
      log_date: selectedDate,
      log_time: mealTime // [신규] 시간 정보 전송
    };

    try {
      if (editingMealId) {
        const response = await axios.put<Meal>(`/logs/meal/${editingMealId}`, mealData, getAuthHeader());
        setDiet(diet.map(m => m.id === editingMealId ? response.data : m));
        setEditingMealId(null);
      } else {
        const response = await axios.post<Meal>('/logs/meal', mealData, getAuthHeader());
        setDiet([...diet, response.data]); // 시간 순서 고려하지 않고 일단 추가 (새로고침 시 정렬됨)
        loadLogs(); // 정렬을 위해 다시 로드 권장
      }
      setMealName('');
      setMealCalories('');
      setMealTime(getCurrentTimeString()); // 시간 초기화
    } catch (error) { console.error(error); }
  };

  const startEditMeal = (meal: Meal) => {
    setMealName(meal.name);
    setMealCalories(meal.calories.toString());
    setMealTime(meal.log_time || getCurrentTimeString());
    setEditingMealId(meal.id);
  };

  const deleteMeal = async (id: number) => {
    if (!window.confirm("Delete?")) return;
    try {
      await axios.delete(`/logs/meal/${id}`, getAuthHeader());
      setDiet(diet.filter(m => m.id !== id));
      if (editingMealId === id) { setMealName(''); setMealCalories(''); setEditingMealId(null); }
    } catch (error) { console.error(error); }
  };

  const handleAddOrUpdateExercise = async () => {
    const duration = parseFloat(exerciseDuration);
    if (!exerciseName || duration <= 0) return;
    const exerciseData = { 
      name: exerciseName, 
      duration_minutes: duration, 
      log_date: selectedDate,
      log_time: exerciseTime // [신규] 시간 정보
    };

    try {
      if (editingExerciseId) {
        const response = await axios.put<Exercise>(`/logs/exercise/${editingExerciseId}`, exerciseData, getAuthHeader());
        setExercise(exercise.map(ex => ex.id === editingExerciseId ? response.data : ex));
        setEditingExerciseId(null);
      } else {
        const response = await axios.post<Exercise>('/logs/exercise', exerciseData, getAuthHeader());
        setExercise([...exercise, response.data]);
        loadLogs();
      }
      setExerciseName('');
      setExerciseDuration('');
      setExerciseTime(getCurrentTimeString());
    } catch (error) { console.error(error); }
  };

  const startEditExercise = (ex: Exercise) => {
    setExerciseName(ex.name);
    setExerciseDuration(ex.duration_minutes.toString());
    setExerciseTime(ex.log_time || getCurrentTimeString());
    setEditingExerciseId(ex.id);
  };

  const deleteExercise = async (id: number) => {
    if (!window.confirm("Delete?")) return;
    try {
      await axios.delete(`/logs/exercise/${id}`, getAuthHeader());
      setExercise(exercise.filter(ex => ex.id !== id));
      if (editingExerciseId === id) { setExerciseName(''); setExerciseDuration(''); setEditingExerciseId(null); }
    } catch (error) { console.error(error); }
  };

  return (
    <div className="health-tracker">
      <div className="date-selector-card">
        <h3>📅 날짜 선택</h3>
        <input type="date" className="date-picker" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} />
      </div>

      <div className="forms-container">
        <div className="form-card">
          <h3>🍎 식단 기록 {editingMealId && <span className="edit-badge">(수정 중)</span>}</h3>
          <div className="input-group">
            {/* [UI 추가] 시간 선택기 */}
            <input type="time" className="input-large" value={mealTime} onChange={(e) => setMealTime(e.target.value)} />
            
            <input type="text" className="input-large" placeholder="음식 이름 (예: 김치찌개)" value={mealName} onChange={(e) => setMealName(e.target.value)} />
            <div className="input-with-button">
              <input type="number" className="input-large" placeholder="칼로리 (kcal)" value={mealCalories} onChange={(e) => setMealCalories(e.target.value)} />
              <button className="ai-estimate-btn" onClick={estimateCalories} disabled={isEstimating || !mealName}>
                {isEstimating ? '⏳' : '🪄 AI 자동 계산'}
              </button>
            </div>
          </div>
          <div className="button-group">
            <button onClick={handleAddOrUpdateMeal} className={`action-btn ${editingMealId ? 'update-btn' : 'add-btn'}`}>
              {editingMealId ? '수정 완료' : '기록 추가'}
            </button>
            {editingMealId && (
              <button className="cancel-btn" onClick={() => { setEditingMealId(null); setMealName(''); setMealCalories(''); }}>취소</button>
            )}
          </div>
        </div>

        <div className="form-card">
          <h3>🏃 운동 기록 {editingExerciseId && <span className="edit-badge">(수정 중)</span>}</h3>
          <div className="input-group">
            {/* [UI 추가] 시간 선택기 */}
            <input type="time" className="input-large" value={exerciseTime} onChange={(e) => setExerciseTime(e.target.value)} />
            
            <input type="text" className="input-large" placeholder="운동 이름 (예: 조깅)" value={exerciseName} onChange={(e) => setExerciseName(e.target.value)} />
            <input type="number" className="input-large" placeholder="운동 시간 (분)" value={exerciseDuration} onChange={(e) => setExerciseDuration(e.target.value)} />
          </div>
          <div className="button-group">
            <button onClick={handleAddOrUpdateExercise} className={`action-btn ${editingExerciseId ? 'update-btn' : 'add-btn'}`}>
              {editingExerciseId ? '수정 완료' : '기록 추가'}
            </button>
            {editingExerciseId && (
              <button className="cancel-btn" onClick={() => { setEditingExerciseId(null); setExerciseName(''); setExerciseDuration(''); }}>취소</button>
            )}
          </div>
        </div>
      </div>

      <div className="logs-container">
        <div className="log-card">
          <h3>📋 오늘의 식단</h3>
          <ul>
            {diet.length === 0 && <li className="empty-msg">기록이 없습니다.</li>}
            {diet.map((m) => (
              <li key={m.id} className="log-item">
                <div className="log-info">
                  <span className="log-name">{m.name}</span>
                  <span className="log-val">
                    {/* [UI 추가] 시간 표시 */}
                    <span className="time-badge">{m.log_time || '--:--'}</span> {m.calories} kcal
                  </span>
                </div>
                <div className="item-actions">
                  <button className="icon-btn edit-btn" onClick={() => startEditMeal(m)}>✏️</button>
                  <button className="icon-btn delete-btn" onClick={() => deleteMeal(m.id)}>🗑️</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="log-card">
          <h3>📋 오늘의 운동</h3>
          <ul>
            {exercise.length === 0 && <li className="empty-msg">기록이 없습니다.</li>}
            {exercise.map((ex) => (
              <li key={ex.id} className="log-item">
                <div className="log-info">
                  <span className="log-name">{ex.name}</span>
                  <span className="log-val">
                    {/* [UI 추가] 시간 표시 */}
                    <span className="time-badge">{ex.log_time || '--:--'}</span> {ex.duration_minutes} 분
                  </span>
                </div>
                <div className="item-actions">
                  <button className="icon-btn edit-btn" onClick={() => startEditExercise(ex)}>✏️</button>
                  <button className="icon-btn delete-btn" onClick={() => deleteExercise(ex.id)}>🗑️</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};

export default App;