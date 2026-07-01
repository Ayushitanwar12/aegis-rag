import { GoogleGenerativeAI } from '@google/generative-ai';

const apiKey = process.env.GEMINI_API_KEY || '';
const genAI = new GoogleGenerativeAI(apiKey);

/**
 * Generates a 768-dimensional embedding vector for the provided text.
 */
export async function getEmbedding(text: string): Promise<number[]> {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in your environment.');
  }
  const model = genAI.getGenerativeModel({ model: 'gemini-embedding-001' });
  const result = await model.embedContent({
    content: { role: 'user', parts: [{ text }] },
    outputDimensionality: 768
  } as any);
  if (result && result.embedding && result.embedding.values) {
    return result.embedding.values;
  }
  throw new Error('Failed to generate embedding vector from Gemini API.');
}
