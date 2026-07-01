import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import { buildSystemInstruction } from './prompt';
import { executeTool } from './toolCalling';
import { RetrievedChunk } from './vector';

const apiKey = process.env.GEMINI_API_KEY || '';
const genAI = new GoogleGenerativeAI(apiKey);

export interface ChatMessage {
  role: 'user' | 'model';
  content: string;
}

export interface GroundedChatParams {
  question: string;
  history: ChatMessage[];
  contextChunks: RetrievedChunk[];
  workspaceId: string;
  onToken: (token: string) => void;
  onToolStart: (tool: { name: string; args: any }) => void;
  onToolEnd: (toolResult: any) => void;
}

/**
 * Runs a grounded chat session with Gemini 1.5 Flash, handling multi-step tool loops.
 */
export async function runGroundedChat({
  question,
  history,
  contextChunks,
  workspaceId,
  onToken,
  onToolStart,
  onToolEnd
}: GroundedChatParams): Promise<void> {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in your environment.');
  }

  // 1. Define tools schema for Gemini using any[] type to bypass SDK typing bugs
  const tools: any[] = [
    {
      functionDeclarations: [
        {
          name: 'save_task',
          description: 'Saves a new task to the active workspace todo list. Call this when the user asks to save, create, add, or remember a task/todo.',
          parameters: {
            type: SchemaType.OBJECT,
            properties: {
              title: {
                type: SchemaType.STRING,
                description: 'The title or description of the task.'
              }
            },
            required: ['title']
          }
        },
        {
          name: 'send_discord_summary',
          description: 'Sends a summary, message, alert, or notification to the configured external webhook channel. Call this when the user asks to send a summary, broadcast, post, or notify Slack/Discord.',
          parameters: {
            type: SchemaType.OBJECT,
            properties: {
              message: {
                type: SchemaType.STRING,
                description: 'The summary or notification content.'
              }
            },
            required: ['message']
          }
        }
      ]
    }
  ];

  // 2. Build system instructions with grounded document context
  const systemInstruction = buildSystemInstruction(contextChunks);

  // 3. Initialize Gemini model
  const chatModel = genAI.getGenerativeModel({
    model: 'gemini-2.5-flash',
    systemInstruction,
    tools
  });

  // 4. Map chat history
  const geminiHistory = history.map(h => ({
    role: h.role === 'user' ? 'user' : 'model',
    parts: [{ text: h.content }]
  }));

  // Start chat session
  const chat = chatModel.startChat({
    history: geminiHistory
  });

  // 5. Send message and intercept tool calls
  let responseStream = await chat.sendMessageStream(question);
  let currentResponse = await responseStream.response;
  let functionCalls = currentResponse.functionCalls();

  // Multi-step tool execution loop
  while (functionCalls && functionCalls.length > 0) {
    const partsForResponse: any[] = [];

    for (const call of functionCalls) {
      const { name, args } = call;

      // Trigger start callback
      onToolStart({ name, args });

      // Validate & execute the tool call
      const toolResult = await executeTool(name, args, workspaceId);

      // Trigger end callback
      onToolEnd(toolResult);

      partsForResponse.push({
        functionResponse: {
          name,
          response: { result: toolResult.result }
        }
      });
    }

    // Send tool execution results back to the model and get next action
    responseStream = await chat.sendMessageStream(partsForResponse);
    currentResponse = await responseStream.response;
    functionCalls = currentResponse.functionCalls();
  }

  // 6. Once tool loop completes, stream the final generated grounded text
  for await (const chunk of responseStream.stream) {
    const text = chunk.text();
    if (text) {
      onToken(text);
    }
  }
}
