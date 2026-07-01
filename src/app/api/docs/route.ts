import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { query, queryOne } from '@/lib/db';
import { getEmbedding } from '@/lib/embeddings';

// Recursive Character Splitter implemented in TypeScript
function splitTextRecursively(
  text: string,
  size = 800,
  overlap = 150
): string[] {
  const separators = ['\n\n', '\n', ' ', ''];
  const chunks: string[] = [];

  function split(txt: string, separatorIdx: number) {
    if (txt.length <= size) {
      chunks.push(txt.trim());
      return;
    }

    if (separatorIdx >= separators.length) {
      // Force split by character count if we outrun separators
      let start = 0;
      while (start < txt.length) {
        const end = Math.min(start + size, txt.length);
        chunks.push(txt.slice(start, end).trim());
        start += size - overlap;
        if (size <= overlap) start += size; // safety
      }
      return;
    }

    const sep = separators[separatorIdx];
    const parts = txt.split(sep);
    let currentChunk = '';

    for (const part of parts) {
      if ((currentChunk + sep + part).length <= size) {
        currentChunk = currentChunk ? currentChunk + sep + part : part;
      } else {
        if (currentChunk) {
          chunks.push(currentChunk.trim());
          const overlapStart = Math.max(0, currentChunk.length - overlap);
          currentChunk = currentChunk.slice(overlapStart) + sep + part;
        } else {
          // Part itself is too large, recurse with next separator
          split(part, separatorIdx + 1);
        }
      }
    }
    if (currentChunk) {
      chunks.push(currentChunk.trim());
    }
  }

  split(text, 0);
  return chunks.filter(c => c.length > 10);
}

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

    const documents = await query(
      'SELECT * FROM documents WHERE workspace_id = $1 ORDER BY created_at DESC',
      [workspaceId]
    );

    return NextResponse.json(documents);
  } catch (error) {
    console.error('Fetch documents error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Parse multipart form
    const formData = await req.formData();
    const file = formData.get('file') as File;
    const workspaceId = formData.get('workspaceId') as string;

    if (!file || !workspaceId) {
      return NextResponse.json({ error: 'file and workspaceId are required' }, { status: 400 });
    }

    // Verify workspace ownership
    const workspace = await queryOne(
      'SELECT * FROM workspaces WHERE id = $1 AND user_id = $2',
      [workspaceId, userId]
    );
    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const filename = file.name;
    const fileBuffer = Buffer.from(await file.arrayBuffer());
    
    interface PageParsed {
      number: number;
      text: string;
    }
    const parsedPages: PageParsed[] = [];

    // Check if PDF
    if (file.type === 'application/pdf' || filename.endsWith('.pdf')) {
      const pdf = require('pdf-parse/lib/pdf-parse.js');
      
      // Custom pagerender to catch page indices
      const renderPage = (pageData: any) => {
        let render_options = {
          normalizeWhitespace: true,
          disableCombineTextItems: false
        };
        return pageData.getTextContent(render_options)
          .then((textContent: any) => {
            let lastY: any, text = '';
            for (let item of textContent.items) {
              if (lastY === item.transform[5] || !lastY) {
                text += item.str;
              } else {
                text += '\n' + item.str;
              }
              lastY = item.transform[5];
            }
            parsedPages.push({ number: pageData.pageIndex + 1, text });
            return text;
          });
      };

      await pdf(fileBuffer, { pagerender: renderPage });
    } else {
      // Treat as plain text
      const textContent = fileBuffer.toString('utf-8');
      parsedPages.push({ number: 1, text: textContent });
    }

    if (parsedPages.length === 0) {
      return NextResponse.json({ error: 'No readable text content found in file' }, { status: 400 });
    }

    // Chunking text page-by-page
    interface ChunkToEmbed {
      text: string;
      page: number;
      chunkIndex: number;
    }
    const chunksToEmbed: ChunkToEmbed[] = [];
    let globalChunkIndex = 0;

    for (const page of parsedPages) {
      const pageChunks = splitTextRecursively(page.text, 800, 150);
      for (const textChunk of pageChunks) {
        chunksToEmbed.push({
          text: textChunk,
          page: page.number,
          chunkIndex: globalChunkIndex++
        });
      }
    }

    if (chunksToEmbed.length === 0) {
      return NextResponse.json({ error: 'Failed to split document text into chunks' }, { status: 400 });
    }

    // IDEMPOTENCY: Delete previous document chunks with same filename in this workspace
    const existingDoc = await queryOne(
      'SELECT id FROM documents WHERE workspace_id = $1 AND filename = $2',
      [workspaceId, filename]
    );

    if (existingDoc) {
      await query('DELETE FROM document_chunks WHERE workspace_id = $1 AND document_id = $2', [workspaceId, existingDoc.id]);
      await query('DELETE FROM documents WHERE id = $1', [existingDoc.id]);
    }

    // Create document record
    const documentId = 'doc_' + Math.random().toString(36).substring(2, 11);
    await query(
      'INSERT INTO documents (id, workspace_id, filename) VALUES ($1, $2, $3)',
      [documentId, workspaceId, filename]
    );

    // Generate embeddings and save chunks
    for (const chunk of chunksToEmbed) {
      const chunkId = `chk_${documentId}_${chunk.chunkIndex}`;
      const embedding = await getEmbedding(chunk.text);
      const embeddingStr = `[${embedding.join(',')}]`;

      await query(
        'INSERT INTO document_chunks (id, workspace_id, document_id, text, page, embedding, chunk_index) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          chunkId,
          workspaceId,
          documentId,
          chunk.text,
          chunk.page,
          embeddingStr,
          chunk.chunkIndex
        ]
      );
    }

    return NextResponse.json({
      success: true,
      documentId,
      filename,
      chunks: chunksToEmbed.length
    });

  } catch (error) {
    console.error('Ingest document error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { filename, workspaceId } = await req.json();

    if (!filename || !workspaceId) {
      return NextResponse.json({ error: 'filename and workspaceId are required' }, { status: 400 });
    }

    // Verify workspace ownership
    const workspace = await queryOne(
      'SELECT * FROM workspaces WHERE id = $1 AND user_id = $2',
      [workspaceId, userId]
    );
    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const existingDoc = await queryOne(
      'SELECT id FROM documents WHERE workspace_id = $1 AND filename = $2',
      [workspaceId, filename]
    );

    if (existingDoc) {
      await query('DELETE FROM document_chunks WHERE workspace_id = $1 AND document_id = $2', [workspaceId, existingDoc.id]);
      await query('DELETE FROM documents WHERE id = $1', [existingDoc.id]);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete document error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
