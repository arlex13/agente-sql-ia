'use client';

import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  toolsUsed?: string[];
}

interface ConnectionStatus {
  conectado: boolean;
  baseDatos?: string;
  error?: string;
}

export default function ChatInterface() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    checkConnection();
  }, []);

  const checkConnection = async () => {
    try {
      const response = await fetch('/api/connection/verify');
      const data = await response.json();
      setConnectionStatus(data);
    } catch (error) {
      console.error('Error verificando conexión:', error);
      setConnectionStatus({
        conectado: false,
        error: 'No se pudo verificar la conexión',
      });
    }
  };

  const sendMessage = async () => {
    if (!input.trim() || isLoading) return;

    const userMessage: Message = {
      role: 'user',
      content: input,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: input,
          history: messages,
        }),
      });

      const data = await response.json();

      if (data.error) {
        const errorMessage: Message = {
          role: 'assistant',
          content: `Error: ${data.error}`,
        };
        setMessages((prev) => [...prev, errorMessage]);
      } else {
        const assistantMessage: Message = {
          role: 'assistant',
          content: data.reply,
          toolsUsed: data.toolsUsed,
        };
        setMessages((prev) => [...prev, assistantMessage]);
      }
    } catch (error: any) {
      console.error('Error enviando mensaje:', error);
      const errorMessage: Message = {
        role: 'assistant',
        content: `Error de conexión: ${error.message}`,
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="container-fluid d-flex flex-column h-100 p-0">
      {/* Header */}
      <div className="bg-primary text-white shadow-sm">
        <div className="container-fluid py-3 px-4">
          <div className="d-flex justify-content-between align-items-center">
            <h1 className="h3 mb-0">
              <i className="fas fa-robot me-2"></i>
              Agente SQL
            </h1>
            <div className="d-flex align-items-center">
              {connectionStatus === null && (
                <span className="badge bg-warning text-dark">
                  <span className="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  Verificando conexión...
                </span>
              )}
              {connectionStatus?.conectado && (
                <span className="badge bg-success">
                  <i className="fas fa-check-circle me-1"></i> Conectado a: <strong className="ms-1">{connectionStatus.baseDatos}</strong>
                </span>
              )}
              {connectionStatus && !connectionStatus.conectado && (
                <span className="badge bg-danger">
                  <i className="fas fa-times-circle me-1"></i> Desconectado: {connectionStatus.error}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-grow-1 overflow-auto bg-light" style={{ minHeight: 0 }}>
        <div className="container py-4">
          {messages.length === 0 && (
            <div className="text-center mt-5">
              <div className="mb-4">
                <i className="fas fa-hand-wave text-primary" style={{ fontSize: '3rem' }}></i>
              </div>
              <h3 className="text-secondary mb-3">¡Hola! Soy tu asistente de SQL Server</h3>
              <p className="text-muted lead">
                Puedo ayudarte a consultar, insertar, actualizar y modificar tu base de datos usando
                lenguaje natural.
              </p>
              
              <div className="card border-0 shadow-sm mt-4 mx-auto" style={{ maxWidth: '700px' }}>
                <div className="card-body">
                  <h5 className="card-title text-start mb-3">
                    <strong>Ejemplos de lo que puedes preguntar:</strong>
                  </h5>
                  <ul className="list-group list-group-flush text-start">
                    <li className="list-group-item border-0 bg-transparent">
                      <span className="badge bg-primary me-2"><i className="fas fa-table"></i></span>
                      Muéstrame todas las tablas de la base de datos
                    </li>
                    <li className="list-group-item border-0 bg-transparent">
                      <span className="badge bg-info me-2"><i className="fas fa-search"></i></span>
                      ¿Cuántos usuarios hay en la base de datos?
                    </li>
                    <li className="list-group-item border-0 bg-transparent">
                      <span className="badge bg-success me-2"><i className="fas fa-plus"></i></span>
                      Inserta un nuevo producto llamado &apos;Laptop HP&apos; con precio 15000
                    </li>
                    <li className="list-group-item border-0 bg-transparent">
                      <span className="badge bg-warning text-dark me-2"><i className="fas fa-edit"></i></span>
                      Actualiza el email del usuario con id 5
                    </li>
                    <li className="list-group-item border-0 bg-transparent">
                      <span className="badge bg-secondary me-2"><i className="fas fa-hammer"></i></span>
                      Crea una tabla llamada &apos;Categorias&apos; con columnas id y nombre
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {messages.map((message, index) => (
            <div key={index} className={`row mb-3 ${message.role === 'user' ? 'justify-content-end' : ''}`}>
              <div className="col-12 col-md-10 col-lg-8">
                <div className={`card border-0 shadow-sm ${message.role === 'user' ? 'bg-primary text-white' : 'bg-white'}`}>
                  <div className="card-body">
                    <div className="d-flex align-items-start">
                      <div className="me-3" style={{ fontSize: '1.5rem', minWidth: '40px' }}>
                        {message.role === 'user' ? <i className="fas fa-user"></i> : <i className="fas fa-robot"></i>}
                      </div>
                      <div className="flex-grow-1">
                        <div className={message.role === 'user' ? 'text-white' : ''}>
                          <ReactMarkdown>{message.content}</ReactMarkdown>
                        </div>
                        {message.toolsUsed && message.toolsUsed.length > 0 && (
                          <div className="mt-2 pt-2 border-top">
                            <small className={message.role === 'user' ? 'text-white-50' : 'text-muted'}>
                              <i className="fas fa-wrench me-1"></i> <strong>Herramientas usadas:</strong> {message.toolsUsed.join(', ')}
                            </small>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="row mb-3">
              <div className="col-12 col-md-10 col-lg-8">
                <div className="card border-0 shadow-sm bg-white">
                  <div className="card-body">
                    <div className="d-flex align-items-start">
                      <div className="me-3" style={{ fontSize: '1.5rem', minWidth: '40px' }}>
                        <i className="fas fa-robot"></i>
                      </div>
                      <div className="flex-grow-1">
                        <div className="d-flex align-items-center">
                          <span className="spinner-border spinner-border-sm text-primary me-2" role="status"></span>
                          <span className="text-muted">Pensando...</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input Area */}
      <div className="bg-white border-top shadow-sm">
        <div className="container py-3">
          <div className="row">
            <div className="col-12">
              <div className="input-group">
                <textarea
                  className="form-control"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyPress={handleKeyPress}
                  placeholder="Escribe tu consulta aquí... (Enter para enviar, Shift+Enter para nueva línea)"
                  rows={2}
                  disabled={isLoading}
                  style={{ resize: 'none' }}
                />
                <button
                  className="btn btn-primary px-4"
                  onClick={sendMessage}
                  disabled={isLoading || !input.trim()}
                  type="button"
                >
                  {isLoading ? (
                    <>
                      <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
                      Procesando...
                    </>
                  ) : (
                    <>
                      <i className="fas fa-paper-plane me-2"></i> Enviar
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
