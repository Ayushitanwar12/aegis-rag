import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { query, queryOne } from '@/lib/db';
import { getEmbedding } from '@/lib/embeddings';
import { searchChunks } from '@/lib/vector';
import { runGroundedChat } from '@/lib/gemini';

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { message, workspaceId, history = [] } = await req.json();

    if (!message || !workspaceId) {
      return NextResponse.json({ error: 'message and workspaceId are required' }, { status: 400 });
    }

    // Verify workspace ownership
    const workspace = await queryOne(
      'SELECT * FROM workspaces WHERE id = $1 AND user_id = $2',
      [workspaceId, userId]
    );
    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const sendEvent = (event: string, data: any) => {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        try {
          // 1. Generate embedding for query
          let queryEmbedding;
          try {
            queryEmbedding = await getEmbedding(message);
          } catch (embErr: any) {
            console.error('Embedding query failed:', embErr);
            sendEvent('error', 'Failed to generate embedding for query. Check your Gemini API Key.');
            controller.close();
            return;
          }

          // 2. Perform isolated vector search
          // Only matches chunks in the active workspace
          const contextChunks = await searchChunks(workspaceId, queryEmbedding, 5, 0.3);

          // Stream debug details for verification (Stretch Goal)
          sendEvent('retrieval_debug', {
            workspaceId,
            workspaceName: workspace.name,
            usedChunks: contextChunks.map(c => ({
              document_name: c.filename,
              content: c.text,
              page: c.page,
              similarity: c.similarity
            }))
          });

          // Save user message to database
          const userMsgId = 'msg_' + Math.random().toString(36).substring(2, 11);
          await query(
            'INSERT INTO messages (id, workspace_id, role, content) VALUES ($1, $2, $3, $4)',
            [userMsgId, workspaceId, 'user', message]
          );

          // 3. Grounded Chat & Tool Call loop
          let responseText = '';
          const activeToolsUsed: any[] = [];

          await runGroundedChat({
            question: message,
            history,
            contextChunks,
            workspaceId,
            onToken: (token) => {
              responseText += token;
              sendEvent('token', { text: token });
            },
            onToolStart: (tool) => {
              sendEvent('tool_start', tool);
            },
            onToolEnd: (toolResult) => {
              activeToolsUsed.push(toolResult);
              sendEvent('tool_end', toolResult);
            }
          });

          // Extract citations
          const citedDocs = [...new Set(contextChunks.map(c => c.filename))];

          // Save model response to database
          const assistantMsgId = 'msg_' + Math.random().toString(36).substring(2, 11);
          await query(
            'INSERT INTO messages (id, workspace_id, role, content, citations) VALUES ($1, $2, $3, $4, $5)',
            [
              assistantMsgId,
              workspaceId,
              'model',
              responseText,
              JSON.stringify(citedDocs)
            ]
          );

          // Signal end of stream
          sendEvent('done', {
            text: responseText,
            citations: citedDocs,
            tools: activeToolsUsed
          });

        } catch (streamErr: any) {
          console.error('SSE chat error:', streamErr);
          sendEvent('error', streamErr.message || 'Stream error');
        } finally {
          controller.close();
        }
      }
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
      }
    });

  } catch (error) {
    console.error('Chat API Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
