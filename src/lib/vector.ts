import { query } from './db';

export interface RetrievedChunk {
  text: string;
  page?: number;
  filename: string;
  similarity: number;
}

/**
 * Searches the unified document_chunks table, filtering strictly by workspace_id first,
 * and then finding the nearest neighbors using pgvector cosine distance: 1 - (embedding <=> $1)
 */
export async function searchChunks(
  workspaceId: string,
  queryEmbedding: number[],
  limit: number = 5,
  minSimilarity: number = 0.3
): Promise<RetrievedChunk[]> {
  // Format vector array to standard Postgres vector string format: [1,2,3...]
  const embeddingString = `[${queryEmbedding.join(',')}]`;
  
  const sql = `
    SELECT 
      c.text,
      c.page,
      d.filename,
      1 - (c.embedding <=> $1::vector) AS similarity
    FROM document_chunks c
    JOIN documents d ON c.document_id = d.id
    WHERE c.workspace_id = $2
    ORDER BY similarity DESC
    LIMIT $3
  `;
  
  const rows = await query(sql, [embeddingString, workspaceId, limit]);
  
  // Clean up types and filter out matches below similarity threshold
  return rows.map((r: any) => ({
    text: r.text,
    page: r.page ? Number(r.page) : undefined,
    filename: r.filename,
    similarity: Number(r.similarity)
  })).filter((c: RetrievedChunk) => c.similarity >= minSimilarity);
}
