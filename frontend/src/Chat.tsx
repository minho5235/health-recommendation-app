import React, { useState, useEffect, useRef } from 'react';

interface ChatProps {
  token: string | null; 
}

interface Message {
  sender: 'user' | 'ai';
  content: string;
}

const Chat: React.FC<ChatProps> = ({ token }) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isConnected, setIsConnected] = useState(false);

  const ws = useRef<WebSocket | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!token) return; 

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/ws?token=${token}`;

    ws.current = new WebSocket(wsUrl);

    ws.current.onopen = () => {
      console.log('WebSocket connected');
      setIsConnected(true);
    };

    ws.current.onmessage = (event) => {
        const text = event.data;
        setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.sender === 'ai') {
                return [...prev.slice(0, -1), { ...last, content: last.content + text }];
            }
            return [...prev, { sender: 'ai', content: text }];
        });
    };

    ws.current.onclose = () => setIsConnected(false);
    return () => ws.current?.close();
  }, [token]); 

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);
  
  const sendMessage = () => {
    if (input.trim() && ws.current?.readyState === WebSocket.OPEN) {
      setMessages(prev => [...prev, { sender: 'user', content: input }]);
      ws.current.send(input);
      setInput('');
    }
  };

  return (
      <div className="chat-card">
          <div className="chat-header">
            <h3>🤖 AI 웰니스 코치</h3>
            <span className={`status-dot ${isConnected ? 'online' : 'offline'}`}>
              {isConnected ? 'Online' : 'Connecting...'}
            </span>
          </div>

          <div className="chat-messages">
              {messages.length === 0 && (
                <div className="chat-placeholder">
                  <p>무엇이든 물어보세요!<br/>"오늘 식단 어때?", "운동 추천해줘" 등</p>
                </div>
              )}
              {messages.map((m, i) => (
                  // [핵심 수정] 클래스 이름을 CSS와 일치시킴 (message-row)
                  <div key={i} className={`message-row ${m.sender}`}>
                    {/* AI일 때만 로봇 아이콘 표시 */}
                    {m.sender === 'ai' && <div className="msg-icon">🤖</div>}
                    
                    {/* 말풍선 (message-bubble) */}
                    <div className={`message-bubble ${m.sender}`}>
                      <pre>{m.content}</pre>
                    </div>
                  </div>
              ))}
              <div ref={messagesEndRef} />
          </div>

          <div className="chat-input-area">
              <input 
                value={input} 
                onChange={e => setInput(e.target.value)} 
                onKeyPress={e => e.key === 'Enter' && sendMessage()}
                placeholder={isConnected ? "메시지를 입력하세요..." : "연결 중..."} 
                disabled={!isConnected} 
              />
              <button onClick={sendMessage} disabled={!isConnected}>
                전송
              </button>
          </div>
      </div>
  );
};

export default Chat;