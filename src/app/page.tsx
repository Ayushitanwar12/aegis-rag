'use client';

import { useState, useEffect, useRef } from 'react';
import { UserButton, useUser } from '@clerk/nextjs';
import { 
  MessageSquare, 
  FileText, 
  CheckSquare, 
  Terminal, 
  Cpu, 
  Plus, 
  Trash2, 
  Send, 
  File, 
  ShieldCheck, 
  Loader2, 
  Database,
  ExternalLink
} from 'lucide-react';
import { Workspace, Document, Message, Task, ToolLog } from '@/types';

export default function Home() {
  const { user, isLoaded } = useUser();

  // App State
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [chatHistory, setChatHistory] = useState<Message[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [toolLogs, setToolLogs] = useState<ToolLog[]>([]);
  
  interface RetrievalDebugInfo {
    workspaceId: string;
    workspaceName: string;
    usedChunks: Array<{
      document_name: string;
      content: string;
      page?: number;
      similarity: number;
    }>;
  }
  const [retrievalDebug, setRetrievalDebug] = useState<RetrievalDebugInfo | null>(null);

  // Forms & UI state
  const [newWsName, setNewWsName] = useState('');
  const [inputText, setInputText] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [activeToolsRunning, setActiveToolsRunning] = useState<Array<{
    name: string;
    args: any;
    status: 'running' | 'success' | 'error';
    id: string;
  }>>([]);
  const [activeTab, setActiveTab] = useState<'docs' | 'tasks' | 'logs' | 'debug'>('docs');
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Fetch workspaces once Clerk loads user session
  useEffect(() => {
    if (isLoaded && user) {
      fetchWorkspaces();
    }
  }, [isLoaded, user]);

  // Fetch all related workspace assets when active workspace switches
  useEffect(() => {
    if (activeWorkspace) {
      fetchWorkspaceData();
    }
  }, [activeWorkspace]);

  // Autoscroll chat
  useEffect(() => {
    scrollToBottom();
  }, [chatHistory, streamingText, activeToolsRunning]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const fetchWorkspaces = async () => {
    try {
      const res = await fetch('/api/workspaces');
      if (res.ok) {
        const data = await res.json();
        setWorkspaces(data);
        if (data.length > 0 && !activeWorkspace) {
          setActiveWorkspace(data[0]);
        }
      }
    } catch (err) {
      console.error('Error fetching workspaces:', err);
    }
  };

  const fetchWorkspaceData = async () => {
    if (!activeWorkspace) return;
    const wsId = activeWorkspace.id;

    await Promise.all([
      fetchDocs(wsId),
      fetchHistory(wsId),
      fetchTasks(wsId),
      fetchLogs(wsId)
    ]);
  };

  const fetchDocs = async (wsId: string) => {
    try {
      const res = await fetch(`/api/docs?workspaceId=${wsId}`);
      if (res.ok) {
        const data = await res.json();
        setDocuments(data);
      }
    } catch (err) {
      console.error('Error fetching docs:', err);
    }
  };

  const fetchHistory = async (wsId: string) => {
    try {
      const res = await fetch(`/api/chat/history?workspaceId=${wsId}`);
      if (res.ok) {
        const data = await res.json();
        setChatHistory(data);
      }
    } catch (err) {
      console.error('Error fetching chat history:', err);
    }
  };

  const fetchTasks = async (wsId: string) => {
    try {
      const res = await fetch(`/api/tasks?workspaceId=${wsId}`);
      if (res.ok) {
        const data = await res.json();
        setTasks(data);
      }
    } catch (err) {
      console.error('Error fetching tasks:', err);
    }
  };

  const fetchLogs = async (wsId: string) => {
    try {
      const res = await fetch(`/api/tool-logs?workspaceId=${wsId}`);
      if (res.ok) {
        const data = await res.json();
        setToolLogs(data);
      }
    } catch (err) {
      console.error('Error fetching tool logs:', err);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;

    try {
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newWsName })
      });
      if (res.ok) {
        const data = await res.json();
        setWorkspaces([...workspaces, data]);
        setActiveWorkspace(data);
        setNewWsName('');
      }
    } catch (err) {
      console.error('Error creating workspace:', err);
    }
  };

  const handleDeleteWorkspace = async (workspaceId: string, name: string) => {
    if (!window.confirm(`Delete workspace "${name}"? This will permanently delete all its uploaded documents, embedded vectors, tasks, and message history.`)) return;

    try {
      const res = await fetch('/api/workspaces', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId })
      });
      if (res.ok) {
        const updated = workspaces.filter(w => w.id !== workspaceId);
        setWorkspaces(updated);
        if (activeWorkspace?.id === workspaceId) {
          setActiveWorkspace(updated[0] || null);
          setRetrievalDebug(null);
        }
      }
    } catch (err) {
      console.error('Error deleting workspace:', err);
    }
  };

  // PDF & Text Ingestion
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeWorkspace) return;

    setIsUploading(true);
    setUploadError('');

    const formData = new FormData();
    formData.append('file', file);
    formData.append('workspaceId', activeWorkspace.id);

    try {
      const res = await fetch('/api/docs', {
        method: 'POST',
        body: formData
      });

      const data = await res.json();

      if (res.ok) {
        fetchDocs(activeWorkspace.id);
      } else {
        setUploadError(data.error || 'Failed to ingest file.');
      }
    } catch (err) {
      setUploadError('Network error uploading document.');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleDeleteDoc = async (filename: string) => {
    if (!activeWorkspace) return;
    if (!window.confirm(`Delete ${filename}? This removes its embedded chunks from the unified vector store.`)) return;

    try {
      const res = await fetch('/api/docs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename,
          workspaceId: activeWorkspace.id
        })
      });

      if (res.ok) {
        fetchDocs(activeWorkspace.id);
        setRetrievalDebug(null);
      }
    } catch (err) {
      console.error('Failed to delete document:', err);
    }
  };

  // Complete task side-effect toggle
  const handleToggleTask = async (taskId: string, currentCompleted: boolean) => {
    if (!activeWorkspace) return;
    try {
      const res = await fetch('/api/tasks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId,
          completed: !currentCompleted,
          workspaceId: activeWorkspace.id
        })
      });

      if (res.ok) {
        fetchTasks(activeWorkspace.id);
      }
    } catch (err) {
      console.error('Failed to update task:', err);
    }
  };

  // SSE streaming chat sender
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isSending || !activeWorkspace) return;

    const messageContent = inputText;
    setInputText('');
    setIsSending(true);
    setStreamingText('');
    setActiveToolsRunning([]);

    // Optimistically push user message to UI
    const newUserMessage: Message = {
      id: 'msg_temp_' + Date.now(),
      workspace_id: activeWorkspace.id,
      role: 'user',
      content: messageContent,
      citations: [],
      created_at: new Date().toISOString()
    };
    setChatHistory(prev => [...prev, newUserMessage]);

    const historyForApi = chatHistory.map(h => ({
      role: h.role,
      content: h.content
    }));

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: messageContent,
          workspaceId: activeWorkspace.id,
          history: historyForApi
        })
      });

      if (!response.ok) throw new Error('Failed to send request.');

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) throw new Error('No readable response stream.');

      let done = false;
      let buffer = '';
      let finalCitations: string[] = [];
      let finalResponseText = '';

      while (!done) {
        const { value, done: doneReading } = await reader.read();
        done = doneReading;
        buffer += decoder.decode(value, { stream: !done });

        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const part of parts) {
          if (!part.trim()) continue;

          const lines = part.split('\n');
          let eventType = 'token';
          let dataStr = '';

          for (const line of lines) {
            if (line.startsWith('event: ')) {
              eventType = line.substring(7).trim();
            } else if (line.startsWith('data: ')) {
              dataStr = line.substring(6).trim();
            }
          }

          if (dataStr) {
            try {
              const data = JSON.parse(dataStr);

              if (eventType === 'retrieval_debug') {
                setRetrievalDebug(data);
              } 
              
              else if (eventType === 'token') {
                setStreamingText(prev => prev + data.text);
                finalResponseText += data.text;
              } 
              
              else if (eventType === 'tool_start') {
                setActiveToolsRunning(prev => [...prev, {
                  name: data.name,
                  args: data.args,
                  status: 'running',
                  id: 'tool_temp_' + Date.now()
                }]);
                
                // Auto switch tabs to reveal tool side effects visually!
                if (data.name === 'save_task') {
                  setActiveTab('tasks');
                } else if (data.name === 'send_discord_summary') {
                  setActiveTab('logs');
                }
              } 
              
              else if (eventType === 'tool_end') {
                setActiveToolsRunning(prev => prev.map(t => {
                  if (t.name === data.tool_name) {
                    return { ...t, status: data.status, result: data.result, id: data.id };
                  }
                  return t;
                }));

                // Refresh lists
                fetchTasks(activeWorkspace.id);
                fetchLogs(activeWorkspace.id);
              } 
              
              else if (eventType === 'done') {
                finalCitations = data.citations || [];
              } 
              
              else if (eventType === 'error') {
                setStreamingText(prev => prev + `\n[Error: ${data}]`);
              }
            } catch (err) {
              console.error('Error parsing SSE event data:', err);
            }
          }
        }
      }

      // Add actual message to history
      setChatHistory(prev => [...prev, {
        id: 'msg_final_' + Date.now(),
        workspace_id: activeWorkspace.id,
        role: 'model',
        content: finalResponseText,
        citations: finalCitations,
        created_at: new Date().toISOString()
      }]);
      setStreamingText('');
      setActiveToolsRunning([]);

    } catch (err) {
      console.error(err);
      setChatHistory(prev => [...prev, {
        id: 'msg_err_' + Date.now(),
        workspace_id: activeWorkspace!.id,
        role: 'model',
        content: "Error completing the request. Verify your API keys, database schemas, and connection strings.",
        citations: [],
        created_at: new Date().toISOString()
      }]);
      setStreamingText('');
      setActiveToolsRunning([]);
    } finally {
      setIsSending(false);
    }
  };

  if (!isLoaded) {
    return (
      <div className="page-loader">
        <div className="spinner spinner-large"></div>
      </div>
    );
  }

  return (
    <div className="dashboard animate-fade">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="brand">
            <div className="brand-icon">🛡️</div>
            <div className="brand-name">Aegis RAG</div>
          </div>
        </div>

        <div className="sidebar-content">
          <div>
            <div className="workspace-section-header">
              <span className="section-title">Workspaces</span>
            </div>
            
            <div className="workspace-list">
              {workspaces.map((ws) => (
                <div
                  key={ws.id}
                  className={`workspace-item flex items-center justify-between group ${activeWorkspace?.id === ws.id ? 'active' : ''}`}
                  onClick={() => {
                    if (!isSending) {
                      setActiveWorkspace(ws);
                      setRetrievalDebug(null);
                    }
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="ws-icon flex-shrink-0">
                      {ws.name.substring(0, 2).toUpperCase()}
                    </div>
                    <span className="truncate flex-1 font-medium">{ws.name}</span>
                  </div>
                  {ws.name !== 'Workspace A' && ws.name !== 'Workspace B' && (
                    <button
                      className="p-1 hover:text-red-500 transition text-gray-500 opacity-0 group-hover:opacity-100 focus:opacity-100"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteWorkspace(ws.id, ws.name);
                      }}
                      title="Delete Workspace"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleCreateWorkspace} className="mt-4 flex gap-2">
              <input
                type="text"
                className="form-input text-xs py-2 px-3"
                placeholder="New Workspace..."
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
              />
              <button
                type="submit"
                className="auth-btn w-auto py-1 px-3 m-0 text-sm font-bold flex items-center justify-center"
              >
                <Plus size={16} />
              </button>
            </form>
          </div>
        </div>

        <div className="sidebar-footer">
          <div className="flex items-center justify-between gap-4">
            <div className="user-details truncate">
              <span className="user-email text-xs font-semibold text-gray-200 block truncate">
                {user?.primaryEmailAddress?.emailAddress}
              </span>
              <span className="text-[10px] text-gray-500 font-medium block">
                Clerk Secure ID
              </span>
            </div>
            <UserButton />
          </div>
        </div>
      </aside>

      {/* Main layout */}
      <main className="main-content">
        <div className="flex h-full w-full">
          
          {/* Chat Window */}
          <div className="chat-panel">
            <div className="panel-header">
              <div className="panel-header-title">
                <h2>{activeWorkspace ? activeWorkspace.name : 'Select Workspace'}</h2>
                <span className="panel-header-subtitle">
                  {activeWorkspace ? `Tenancy Boundary: ${activeWorkspace.id}` : 'Tenancy Isolation Active'}
                </span>
              </div>
            </div>

            {chatHistory.length === 0 && !streamingText ? (
              <div className="chat-empty-state">
                <div className="empty-icon text-5xl mb-4">💬</div>
                <h3 className="empty-title text-xl font-bold">Secure grounded assistant</h3>
                <p className="empty-desc text-sm max-w-sm text-gray-400">
                  Ask a question. The assistant retrieves data strictly from documents uploaded to the active workspace.
                </p>
                <div className="mt-6 p-4 bg-purple-950/20 border border-purple-900/30 rounded-xl text-xs text-left max-w-sm">
                  <strong>Try it:</strong> Switch between Workspaces A and B, upload different PDFs, and watch pgvector restrict retrieval boundaries!
                </div>
              </div>
            ) : (
              <div className="messages-list">
                {chatHistory.map((msg) => (
                  <div key={msg.id} className={`message-wrapper ${msg.role === 'user' ? 'user' : 'model'}`}>
                    <div className="message-meta">
                      <span>{msg.role === 'user' ? 'You' : 'Assistant'}</span>
                      <span>•</span>
                      <span>{new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    
                    <div className="message-bubble">
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                      
                      {msg.citations && msg.citations.length > 0 && (
                        <div className="citations-container">
                          {msg.citations.map((cite, idx) => (
                            <span key={idx} className="citation-tag" title="Source document referenced">
                              📄 {cite}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {/* Show running tools */}
                {activeToolsRunning.map((tool, idx) => (
                  <div key={tool.id || idx} className="message-wrapper model">
                    <div className="message-meta">
                      <span>System Agent</span>
                    </div>
                    <div className="tool-status-bubble">
                      <div className={`tool-indicator ${tool.status}`}></div>
                      <span className="font-mono text-xs text-yellow-400">
                        {tool.status === 'running' 
                          ? `Calling: ${tool.name}(${JSON.stringify(tool.args)})` 
                          : `Execution resolved: ${tool.name} [${tool.status}]`}
                      </span>
                    </div>
                  </div>
                ))}

                {/* Stream buffer */}
                {streamingText && (
                  <div className="message-wrapper model">
                    <div className="message-meta">
                      <span>Assistant</span>
                      <span>•</span>
                      <span>Streaming...</span>
                    </div>
                    <div className="message-bubble">
                      <div className="whitespace-pre-wrap">{streamingText}</div>
                    </div>
                  </div>
                )}
                
                <div ref={messagesEndRef} />
              </div>
            )}

            <div className="chat-input-area">
              <form onSubmit={handleSendChat} className="chat-form">
                <input
                  type="text"
                  className="chat-input"
                  placeholder="Ask a question grounded in your documents..."
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  disabled={isSending || !activeWorkspace}
                />
                <button
                  type="submit"
                  className="chat-send-btn"
                  disabled={isSending || !inputText.trim() || !activeWorkspace}
                >
                  {isSending ? (
                    <Loader2 className="animate-spin" size={18} />
                  ) : (
                    <Send size={18} />
                  )}
                </button>
              </form>
            </div>
          </div>

          {/* Right side tab view */}
          <div className="observability-panel">
            <div className="tabs-header">
              <button
                className={`tab-btn ${activeTab === 'docs' ? 'active' : ''}`}
                onClick={() => setActiveTab('docs')}
              >
                <div className="flex items-center gap-1.5 justify-center">
                  <FileText size={14} />
                  <span>Docs ({documents.length})</span>
                </div>
              </button>
              <button
                className={`tab-btn ${activeTab === 'tasks' ? 'active' : ''}`}
                onClick={() => setActiveTab('tasks')}
              >
                <div className="flex items-center gap-1.5 justify-center">
                  <CheckSquare size={14} />
                  <span>Tasks ({tasks.length})</span>
                </div>
              </button>
              <button
                className={`tab-btn ${activeTab === 'logs' ? 'active' : ''}`}
                onClick={() => setActiveTab('logs')}
              >
                <div className="flex items-center gap-1.5 justify-center">
                  <Terminal size={14} />
                  <span>Logs</span>
                </div>
              </button>
              <button
                className={`tab-btn ${activeTab === 'debug' ? 'active' : ''}`}
                onClick={() => setActiveTab('debug')}
              >
                <div className="flex items-center gap-1.5 justify-center">
                  <ShieldCheck size={14} />
                  <span>Debug</span>
                </div>
              </button>
            </div>

            <div className="tab-content">
              {/* Documents tab */}
              {activeTab === 'docs' && (
                <div className="flex flex-col gap-5">
                  <div>
                    <label className="upload-zone">
                      <input
                        type="file"
                        accept=".pdf,.txt,.md"
                        className="hidden"
                        onChange={handleFileUpload}
                        disabled={isUploading || !activeWorkspace}
                      />
                      <div className="upload-icon">📁</div>
                      <div className="upload-text text-sm font-semibold">
                        {isUploading ? 'Extracting & Embedding PDF...' : 'Upload PDF / Text Document'}
                      </div>
                      <div className="upload-sub text-[10px] text-gray-500">Supports PDF, TXT, MD (Max 5MB)</div>
                    </label>
                    
                    {uploadError && (
                      <div className="error-banner mt-3">
                        {uploadError}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="section-title">Workspace Documents</div>
                    {documents.length === 0 ? (
                      <div className="text-gray-500 text-xs text-center py-6">
                        No documents uploaded yet in this workspace.
                      </div>
                    ) : (
                      <div className="doc-list">
                        {documents.map((doc) => (
                          <div key={doc.id} className="doc-card">
                            <div className="doc-info truncate mr-2">
                              <span className="doc-name truncate font-medium text-xs text-gray-200">
                                {doc.filename}
                              </span>
                              <span className="doc-meta text-[10px] text-gray-500 block mt-0.5">
                                {new Date(doc.created_at).toLocaleDateString()}
                              </span>
                            </div>
                            <button
                              className="delete-doc-btn p-1.5 text-gray-500 hover:text-red-500 transition"
                              onClick={() => handleDeleteDoc(doc.filename)}
                              title="Delete Document"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tasks Tab */}
              {activeTab === 'tasks' && (
                <div className="flex flex-col gap-5">
                  <div className="section-title">Workspace Tasks (Created by AI Tools)</div>
                  {tasks.length === 0 ? (
                    <div className="text-gray-500 text-xs text-center py-6">
                      No tasks found. Tell the AI: "Create a task to draft the Q3 proposal" to trigger the Zod-validated <code>save_task</code> tool and see it appear here!
                    </div>
                  ) : (
                    <div className="task-list">
                      {tasks.map((task) => (
                        <div key={task.id} className={`task-card ${task.completed ? 'completed opacity-50' : ''}`}>
                          <input
                            type="checkbox"
                            className="task-checkbox"
                            checked={task.completed}
                            onChange={() => handleToggleTask(task.id, task.completed)}
                          />
                          <div className="flex-1 truncate">
                            <div className="task-title text-xs font-semibold text-gray-200 truncate">
                              {task.title}
                            </div>
                            <div className="task-date text-[9px] text-gray-500 mt-0.5">
                              Created {new Date(task.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tool Logs Tab */}
              {activeTab === 'logs' && (
                <div className="flex flex-col gap-5">
                  <div className="section-title">Tool Execution History (Audit Logs)</div>
                  {toolLogs.length === 0 ? (
                    <div className="text-gray-500 text-xs text-center py-6">
                      No tools executed yet. Ask the AI to write a task or send a Discord summary to activate.
                    </div>
                  ) : (
                    <div className="log-list">
                      {toolLogs.map((log) => {
                        let parsedArgs = {};
                        let parsedResult = {};
                        try {
                          parsedArgs = JSON.parse(log.arguments);
                          parsedResult = JSON.parse(log.result);
                        } catch (e) {}

                        const isError = log.status === 'error';

                        return (
                          <div key={log.id} className="log-card">
                            <div className="log-card-header flex items-center justify-between mb-2">
                              <span className="log-name text-xs font-mono font-bold text-yellow-500">
                                ⚙️ {log.tool_name}
                              </span>
                              <span className={`log-status text-[9px] py-0.5 px-2 rounded font-semibold ${isError ? 'error bg-red-950/40 text-red-400' : 'success bg-green-950/40 text-green-400'}`}>
                                {log.status.toUpperCase()}
                              </span>
                            </div>
                            <div className="mt-2">
                              <strong className="text-[10px] text-gray-500 block mb-0.5 font-sans">Arguments (Zod Checked):</strong>
                              <pre className="log-body font-mono text-[10px] bg-black/30 p-2 rounded text-blue-400 max-h-24 overflow-y-auto">
                                {JSON.stringify(parsedArgs, null, 2)}
                              </pre>
                            </div>
                            <div className="mt-2">
                              <strong className="text-[10px] text-gray-500 block mb-0.5 font-sans">Execution Result:</strong>
                              <pre className="log-body font-mono text-[10px] bg-black/30 p-2 rounded text-green-300 max-h-24 overflow-y-auto">
                                {JSON.stringify(parsedResult, null, 2)}
                              </pre>
                            </div>
                            <div className="log-time text-right text-[8px] text-gray-600 mt-2 font-mono">
                              {new Date(log.created_at).toLocaleString()}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Retrieval Debug Tab (Stretch Goal) */}
              {activeTab === 'debug' && (
                <div className="debug-section flex flex-col gap-4">
                  <div className="section-title">Tenancy Verification Engine</div>
                  
                  {!retrievalDebug ? (
                    <div className="text-gray-500 text-xs text-center py-6">
                      Ask the AI a question to inspect the exact vector search coordinates and verify tenancy isolation.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-4">
                      <div className="debug-heading text-xs font-bold text-gray-500 uppercase tracking-wider">
                        Active Tenancy Scope
                      </div>
                      <div className="debug-meta-box">
                        <div className="debug-meta-row">
                          <span className="debug-label">Workspace:</span>
                          <span className="debug-value">{retrievalDebug.workspaceName}</span>
                        </div>
                        <div className="debug-meta-row">
                          <span className="debug-label">Workspace ID:</span>
                          <span className="debug-value font-mono text-[10px] text-purple-400 truncate">
                            {retrievalDebug.workspaceId}
                          </span>
                        </div>
                        <div className="debug-meta-row">
                          <span className="debug-label">SQL Filter:</span>
                          <span className="debug-value text-green-400 font-semibold">STRICT ENFORCED</span>
                        </div>
                      </div>

                      <div className="debug-heading text-xs font-bold text-gray-500 uppercase tracking-wider">
                        Retrieved Chunks ({retrievalDebug.usedChunks.length})
                      </div>

                      {retrievalDebug.usedChunks.length === 0 ? (
                        <div className="text-red-400 text-xs py-2 bg-red-950/20 border border-red-900/30 p-3 rounded-lg">
                          No vector chunks retrieved. The similarity score fell below the 30% boundary threshold. The assistant will refuse to answer.
                        </div>
                      ) : (
                        retrievalDebug.usedChunks.map((chunk, idx) => (
                          <div key={idx} className="debug-chunk-card bg-purple-950/5 border border-purple-900/20 p-3 rounded-lg flex flex-col gap-2">
                            <div className="debug-chunk-header flex items-center justify-between text-[10px] border-b border-gray-800 pb-1.5">
                              <span className="debug-chunk-source font-semibold text-purple-400 truncate max-w-[60%]">
                                📄 {chunk.document_name} {chunk.page ? `(Page ${chunk.page})` : ''}
                              </span>
                              <span className="debug-chunk-similarity text-green-400 font-mono">
                                Match: {Math.round(chunk.similarity * 100)}%
                              </span>
                            </div>
                            <div className="debug-chunk-content text-[11px] text-gray-400 whitespace-pre-wrap leading-relaxed">
                              {chunk.content}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

        </div>
      </main>
    </div>
  );
}
