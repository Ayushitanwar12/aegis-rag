import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { query } from '@/lib/db';

export async function GET() {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fetch workspaces for Clerk userId
    let workspaces = await query(
      'SELECT * FROM workspaces WHERE user_id = $1 ORDER BY created_at ASC',
      [userId]
    );

    // LAZY PROVISIONING: If this is the user's first login, create Workspace A and Workspace B automatically
    if (workspaces.length === 0) {
      const wsAId = 'ws_' + Math.random().toString(36).substring(2, 11);
      const wsBId = 'ws_' + Math.random().toString(36).substring(2, 11);

      await query(
        'INSERT INTO workspaces (id, user_id, name) VALUES ($1, $2, $3)',
        [wsAId, userId, 'Workspace A']
      );
      await query(
        'INSERT INTO workspaces (id, user_id, name) VALUES ($1, $2, $3)',
        [wsBId, userId, 'Workspace B']
      );

      // Re-fetch workspaces
      workspaces = await query(
        'SELECT * FROM workspaces WHERE user_id = $1 ORDER BY created_at ASC',
        [userId]
      );
    }

    return NextResponse.json(workspaces);
  } catch (error) {
    console.error('Fetch workspaces error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { name } = await req.json();
    if (!name || !name.trim()) {
      return NextResponse.json({ error: 'Workspace name is required' }, { status: 400 });
    }

    const id = 'ws_' + Math.random().toString(36).substring(2, 11);
    await query(
      'INSERT INTO workspaces (id, user_id, name) VALUES ($1, $2, $3)',
      [id, userId, name.trim()]
    );

    return NextResponse.json({ id, name: name.trim() });
  } catch (error) {
    console.error('Create workspace error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { workspaceId } = await req.json();
    if (!workspaceId) {
      return NextResponse.json({ error: 'workspaceId is required' }, { status: 400 });
    }

    // Delete the workspace. The database ON DELETE CASCADE handles all related docs, chunks, tasks, messages, etc.
    await query(
      'DELETE FROM workspaces WHERE id = $1 AND user_id = $2',
      [workspaceId, userId]
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete workspace error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
