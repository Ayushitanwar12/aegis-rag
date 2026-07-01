import { z } from 'zod';
import { query } from './db';

// Zod schemas for input validation
export const saveTaskSchema = z.object({
  title: z.string().min(3, { message: 'Task title must be at least 3 characters long' })
});

export const sendDiscordSummarySchema = z.object({
  message: z.string().min(5, { message: 'Summary message must be at least 5 characters long' })
});

export interface ToolExecutionResult {
  tool_name: string;
  arguments: any;
  result: any;
  status: 'success' | 'error';
}

/**
 * Validates arguments against schemas and executes the tool actions requested by Gemini.
 * Stores audit logs in the tool_logs table.
 */
export async function executeTool(
  name: string,
  args: any,
  workspaceId: string
): Promise<ToolExecutionResult> {
  const logId = 'log_' + Math.random().toString(36).substring(2, 11);
  let result: any = null;
  let status: 'success' | 'error' = 'success';

  try {
    if (name === 'save_task') {
      // 1. Zod Validation
      const parsed = saveTaskSchema.parse(args);
      const taskId = 'task_' + Math.random().toString(36).substring(2, 11);
      
      await query(
        'INSERT INTO tasks (id, workspace_id, title, completed) VALUES ($1, $2, $3, $4)',
        [taskId, workspaceId, parsed.title.trim(), false]
      );
      
      result = { status: 'success', message: `Task "${parsed.title}" created with ID ${taskId}.` };
    } 
    
    else if (name === 'send_discord_summary') {
      // 1. Zod Validation
      const parsed = sendDiscordSummarySchema.parse(args);
      const webhookUrl = process.env.WEBHOOK_URL;
      
      if (!webhookUrl) {
        result = { 
          status: 'warning', 
          message: 'Webhook URL not configured in environment, but message logged: ' + parsed.message 
        };
      } else {
        const response = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: parsed.message })
        });
        
        if (response.ok) {
          result = { status: 'success', message: 'Notification sent successfully.' };
        } else {
          throw new Error(`Webhook responded with status ${response.status}`);
        }
      }
    } 
    
    else {
      throw new Error(`Unknown tool requested: ${name}`);
    }
  } catch (err: any) {
    status = 'error';
    // Format validation or general errors
    const errorMsg = err.errors 
      ? err.errors.map((e: any) => e.message).join(', ') 
      : err.message;
    
    result = { status: 'error', error: errorMsg };
  }

  // 2. Persist tool log in database for dashboard observability
  try {
    await query(
      'INSERT INTO tool_logs (id, workspace_id, tool_name, arguments, result, status) VALUES ($1, $2, $3, $4, $5, $6)',
      [
        logId, 
        workspaceId, 
        name, 
        JSON.stringify(args), 
        JSON.stringify(result), 
        status
      ]
    );
  } catch (logErr) {
    console.error('Failed to save tool execution log:', logErr);
  }

  return {
    tool_name: name,
    arguments: args,
    result,
    status
  };
}
