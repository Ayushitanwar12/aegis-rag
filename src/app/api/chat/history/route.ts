import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { query, queryOne } from '@/lib/db';

export async function GET(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get('workspaceId');

    if (!workspaceId) {
      return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
    }

    // Verify workspace ownership
    const workspace = await queryOne(
      'SELECT * FROM workspaces WHERE id = $1 AND user_id = $2',
      [workspaceId, userId]
    );
    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const messages = await query(
      'SELECT * FROM messages WHERE workspace_id = $1 ORDER BY created_at ASC LIMIT 100',
      [workspaceId]
    );

    // Map database rows back to UI history contracts
    const history = messages.map((m: any) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      citations: m.citations ? JSON.parse(m.citations) : [],
      created_at: m.created_at
    }));

    return NextResponse.json(history);
  } catch (error) {
    console.error('Fetch chat history error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
