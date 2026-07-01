export interface Workspace {
  id: string;
  name: string;
  user_id: string;
  created_at: string;
}

export interface Document {
  id: string;
  workspace_id: string;
  filename: string;
  created_at: string;
}

export interface DocumentChunk {
  id: string;
  workspace_id: string;
  document_id: string;
  text: string;
  page?: number;
  embedding: number[];
  chunk_index: number;
}

export interface Task {
  id: string;
  workspace_id: string;
  title: string;
  completed: boolean;
  created_at: string;
}

export interface ToolLog {
  id: string;
  workspace_id: string;
  tool_name: string;
  arguments: string;
  result: string;
  status: 'success' | 'error';
  created_at: string;
}

export interface Message {
  id: string;
  workspace_id: string;
  role: 'user' | 'model';
  content: string;
  citations?: string[]; // JSON array of filenames
  created_at: string;
}
