import { Pool } from 'pg';

// Bypass SSL certificate validation errors for local dev environment
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

// Create a connection pool to Supabase Postgres
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : undefined
});

/**
 * Execute a SQL query against Supabase PostgreSQL.
 */
export async function query<T = any>(text: string, params?: any[]): Promise<T[]> {
  const client = await pool.connect();
  try {
    const res = await client.query(text, params);
    return res.rows;
  } finally {
    client.release();
  }
}

/**
 * Helper to fetch a single row or return null.
 */
export async function queryOne<T = any>(text: string, params?: any[]): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] || null;
}

export default pool;
