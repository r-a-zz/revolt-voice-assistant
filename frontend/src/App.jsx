import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  Mic, 
  MicOff, 
  Phone, 
  PhoneOff, 
  MessageCircle, 
  Send, 
  Volume2, 
  VolumeX,
  Settings,
  User,
  Bot,
  Loader2,
  AlertCircle
} from 'lucide-react';

const VoiceChatApp = () => {
  // Connection states
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  
  // Audio/Recording states
  const [isRecording, setIsRecording] = useState(false);
  const [isAITalking, setIsAITalking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  
  // Chat states
  const [messages, setMessages] = useState([]);
  const [textInput, setTextInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  
  // UI states
  const [showSettings, setShowSettings] = useState(false);
  const [serverUrl, setServerUrl] = useState('ws://localhost:3001');
  
  // Refs
  const wsRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioStreamRef = useRef(null);
  const speechSynthesisRef = useRef(null);
  const messagesEndRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);

  // Auto-scroll to bottom of messages
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, []);

  // Enhanced connection with retry logic
  const connectToServer = useCallback(async () => {
    if (isConnecting || isConnected) return;
    
    setIsConnecting(true);
    setConnectionError('');
    
    try {
      wsRef.current = new WebSocket(serverUrl);
      
      wsRef.current.onopen = () => {
        console.log('Connected to server');
        setIsConnected(true);
        setIsConnecting(false);
        setConnectionError('');
        
        // Initialize session
        wsRef.current.send(JSON.stringify({ type: 'start_session' }));
      };

      wsRef.current.onmessage = (event) => {
        const data = JSON.parse(event.data);
        console.log('Received:', data);
        
        switch (data.type) {
          case 'session_started':
            addMessage('ai', 'Hi! I\'m Rev, your Revolt Motors assistant. How can I help you today?');
            break;
          case 'text_response':
            addMessage('ai', data.text);
            setIsTyping(false);
            break;
          case 'audio_response':
            addMessage('ai', data.text);
            if (!isMuted) {
              speakText(data.text);
            }
            setIsTyping(false);
            break;
          case 'error':
            addMessage('error', data.message);
            setIsTyping(false);
            break;
          case 'typing':
            setIsTyping(true);
            break;
        }
      };

      wsRef.current.onclose = (event) => {
        console.log('Disconnected from server', event);
        setIsConnected(false);
        setIsConnecting(false);
        setIsRecording(false);
        setIsAITalking(false);
        
        if (event.code !== 1000) { // Not a normal closure
          setConnectionError('Connection lost. Attempting to reconnect...');
          // Auto-reconnect after 3 seconds
          reconnectTimeoutRef.current = setTimeout(() => {
            connectToServer();
          }, 3000);
        }
      };

      wsRef.current.onerror = (error) => {
        console.error('WebSocket error:', error);
        setConnectionError('Failed to connect to server. Please check your connection.');
        setIsConnecting(false);
      };

    } catch (error) {
      console.error('Connection error:', error);
      setConnectionError('Failed to connect to server');
      setIsConnecting(false);
    }
  }, [serverUrl, isMuted, isConnecting, isConnected]);

  const disconnectFromServer = () => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
    }
    
    if (wsRef.current) {
      wsRef.current.close(1000); // Normal closure
    }
    
    setIsConnected(false);
    setIsRecording(false);
    setIsAITalking(false);
    stopSpeaking();
  };

  const addMessage = (type, content) => {
    const message = {
      id: Date.now() + Math.random(),
      type,
      content,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setMessages(prev => [...prev, message]);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true
        }
      });

      audioStreamRef.current = stream;

      // Stop AI from talking when user starts speaking
      if (isAITalking) {
        stopSpeaking();
      }

      mediaRecorderRef.current = new MediaRecorder(stream, {
        mimeType: 'audio/webm'
      });

      const audioChunks = [];

      mediaRecorderRef.current.ondataavailable = (event) => {
        audioChunks.push(event.data);
      };

      mediaRecorderRef.current.onstop = async () => {
        const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
        const arrayBuffer = await audioBlob.arrayBuffer();
        const base64Audio = btoa(String.fromCharCode(...new Uint8Array(arrayBuffer)));

        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({
            type: 'audio_data',
            audio: base64Audio
          }));
          setIsTyping(true);
        }
      };

      mediaRecorderRef.current.start();
      setIsRecording(true);
      addMessage('user', '🎤 Recording...');

    } catch (error) {
      console.error('Recording error:', error);
      addMessage('error', 'Failed to start recording: ' + error.message);
      setConnectionError('Microphone access denied. Please allow microphone access and try again.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach(track => track.stop());
    }
    
    setIsRecording(false);
  };

  const speakText = (text) => {
    if ('speechSynthesis' in window && !isMuted) {
      // Stop any ongoing speech
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      utterance.onstart = () => {
        setIsAITalking(true);
      };

      utterance.onend = () => {
        setIsAITalking(false);
      };

      utterance.onerror = () => {
        setIsAITalking(false);
      };

      speechSynthesisRef.current = utterance;
      window.speechSynthesis.speak(utterance);
    }
  };

  const stopSpeaking = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsAITalking(false);
  };

  const sendTextMessage = () => {
    if (textInput.trim() && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      // Stop AI if talking
      if (isAITalking) {
        stopSpeaking();
      }

      wsRef.current.send(JSON.stringify({
        type: 'text_message',
        text: textInput
      }));

      addMessage('user', textInput);
      setTextInput('');
      setIsTyping(true);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendTextMessage();
    }
  };

  const toggleMute = () => {
    setIsMuted(!isMuted);
    if (!isMuted && isAITalking) {
      stopSpeaking();
    }
  };

  const getStatusText = () => {
    if (isConnecting) return 'Connecting...';
    if (!isConnected) return 'Disconnected';
    if (isRecording) return 'Listening...';
    if (isAITalking) return 'AI Speaking...';
    if (isTyping) return 'AI is typing...';
    return 'Ready';
  };

  const getStatusColor = () => {
    if (isConnecting) return 'text-yellow-400';
    if (!isConnected) return 'text-red-400';
    if (isRecording) return 'text-green-400';
    if (isAITalking) return 'text-blue-400';
    if (isTyping) return 'text-purple-400';
    return 'text-green-400';
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900">
      {/* Header */}
      <header className="bg-black/20 backdrop-blur-lg border-b border-white/10">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 bg-gradient-to-r from-purple-500 to-blue-500 rounded-lg flex items-center justify-center">
                <Bot className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-white">Revolt Motors AI Assistant</h1>
                <p className={`text-sm ${getStatusColor()}`}>
                  {getStatusText()}
                  {isTyping && <Loader2 className="inline w-3 h-3 ml-1 animate-spin" />}
                </p>
              </div>
            </div>
            
            <div className="flex items-center space-x-2">
              <button
                onClick={toggleMute}
                className={`p-2 rounded-lg transition-colors ${
                  isMuted 
                    ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' 
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
                title={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
              
              <button
                onClick={() => setShowSettings(!showSettings)}
                className="p-2 rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors"
                title="Settings"
              >
                <Settings className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-4 py-6">
        {/* Connection Error */}
        {connectionError && (
          <div className="mb-4 p-4 bg-red-500/10 border border-red-500/20 rounded-lg flex items-center space-x-3">
            <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0" />
            <span className="text-red-300">{connectionError}</span>
          </div>
        )}

        {/* Settings Panel */}
        {showSettings && (
          <div className="mb-6 p-4 bg-white/5 backdrop-blur-lg border border-white/10 rounded-lg">
            <h3 className="text-lg font-semibold text-white mb-3">Settings</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">
                  Server URL
                </label>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-white/10 border border-white/20 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  placeholder="ws://localhost:3001"
                />
              </div>
            </div>
          </div>
        )}

        {/* Main Chat Interface */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Chat Messages */}
          <div className="lg:col-span-2">
            <div className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-white/10">
                <h2 className="text-lg font-semibold text-white flex items-center">
                  <MessageCircle className="w-5 h-5 mr-2" />
                  Conversation
                </h2>
              </div>
              
              <div className="h-96 overflow-y-auto p-4 space-y-4">
                {messages.length === 0 ? (
                  <div className="text-center text-gray-400 py-8">
                    <Bot className="w-12 h-12 mx-auto mb-3 opacity-50" />
                    <p>Start a conversation with Rev!</p>
                  </div>
                ) : (
                  messages.map((message) => (
                    <div
                      key={message.id}
                      className={`flex ${
                        message.type === 'user' ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <div
                        className={`max-w-xs lg:max-w-md px-4 py-2 rounded-lg ${
                          message.type === 'user'
                            ? 'bg-purple-600 text-white'
                            : message.type === 'error'
                            ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                            : 'bg-white/10 text-white'
                        }`}
                      >
                        <div className="flex items-start space-x-2">
                          {message.type === 'ai' && (
                            <Bot className="w-4 h-4 mt-0.5 flex-shrink-0" />
                          )}
                          {message.type === 'user' && (
                            <User className="w-4 h-4 mt-0.5 flex-shrink-0" />
                          )}
                          <div className="flex-1">
                            <p className="text-sm">{message.content}</p>
                            <p className="text-xs opacity-70 mt-1">{message.timestamp}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>
              
              {/* Text Input */}
              <div className="p-4 border-t border-white/10">
                <div className="flex space-x-2">
                  <input
                    type="text"
                    value={textInput}
                    onChange={(e) => setTextInput(e.target.value)}
                    onKeyPress={handleKeyPress}
                    placeholder="Type your message..."
                    disabled={!isConnected}
                    className="flex-1 px-4 py-2 bg-white/10 border border-white/20 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-50"
                  />
                  <button
                    onClick={sendTextMessage}
                    disabled={!isConnected || !textInput.trim()}
                    className="px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Control Panel */}
          <div className="space-y-6">
            {/* Connection Controls */}
            <div className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-xl p-6">
              <h3 className="text-lg font-semibold text-white mb-4">Connection</h3>
              
              {!isConnected ? (
                <button
                  onClick={connectToServer}
                  disabled={isConnecting}
                  className="w-full py-3 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white rounded-lg font-medium transition-colors flex items-center justify-center space-x-2"
                >
                  {isConnecting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Connecting...</span>
                    </>
                  ) : (
                    <>
                      <Phone className="w-5 h-5" />
                      <span>Connect</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  onClick={disconnectFromServer}
                  className="w-full py-3 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors flex items-center justify-center space-x-2"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span>Disconnect</span>
                </button>
              )}
            </div>

            {/* Voice Controls */}
            <div className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-xl p-6">
              <h3 className="text-lg font-semibold text-white mb-4">Voice Control</h3>
              
              <div className="space-y-3">
                {!isRecording ? (
                  <button
                    onClick={startRecording}
                    disabled={!isConnected}
                    className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-medium transition-colors flex items-center justify-center space-x-2"
                  >
                    <Mic className="w-5 h-5" />
                    <span>Start Recording</span>
                  </button>
                ) : (
                  <button
                    onClick={stopRecording}
                    className="w-full py-3 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors flex items-center justify-center space-x-2 animate-pulse"
                  >
                    <MicOff className="w-5 h-5" />
                    <span>Stop Recording</span>
                  </button>
                )}
                
                {isAITalking && (
                  <button
                    onClick={stopSpeaking}
                    className="w-full py-2 bg-yellow-600 hover:bg-yellow-700 text-white rounded-lg font-medium transition-colors flex items-center justify-center space-x-2"
                  >
                    <VolumeX className="w-4 h-4" />
                    <span>Stop Speaking</span>
                  </button>
                )}
              </div>
              
              <div className="mt-4 p-3 bg-white/5 rounded-lg">
                <p className="text-sm text-gray-300">
                  💡 <strong>Tip:</strong> Click "Start Recording" to speak with the AI, or type your message in the chat.
                </p>
              </div>
            </div>

            {/* Status Info */}
            <div className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-xl p-6">
              <h3 className="text-lg font-semibold text-white mb-4">Status</h3>
              
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span className="text-gray-300">Connection:</span>
                  <span className={`font-medium ${isConnected ? 'text-green-400' : 'text-red-400'}`}>
                    {isConnected ? 'Connected' : 'Disconnected'}
                  </span>
                </div>
                
                <div className="flex justify-between">
                  <span className="text-gray-300">Microphone:</span>
                  <span className={`font-medium ${isRecording ? 'text-green-400' : 'text-gray-400'}`}>
                    {isRecording ? 'Active' : 'Inactive'}
                  </span>
                </div>
                
                <div className="flex justify-between">
                  <span className="text-gray-300">Audio:</span>
                  <span className={`font-medium ${isMuted ? 'text-red-400' : 'text-green-400'}`}>
                    {isMuted ? 'Muted' : 'Enabled'}
                  </span>
                </div>
                
                <div className="flex justify-between">
                  <span className="text-gray-300">Messages:</span>
                  <span className="font-medium text-blue-400">{messages.length}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VoiceChatApp;