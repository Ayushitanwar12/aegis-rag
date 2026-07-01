import 'dotenv/config';
import { query } from './src/lib/db';
import { getEmbedding } from './src/lib/embeddings';
import { searchChunks } from './src/lib/vector';
import { runGroundedChat } from './src/lib/gemini';

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runTest() {
  console.log('==================================================');
  console.log(' Aegis RAG: Running Tenancy Isolation Tests (TS)');
  console.log('==================================================\n');

  if (!process.env.GEMINI_API_KEY) {
    console.error('ERROR: GEMINI_API_KEY environment variable is not set.');
    console.error('Please configure your .env file with your Google Gemini key.');
    process.exit(1);
  }

  try {
    // 1. Create a test Clerk user mock ID
    const mockUserId = 'usr_clerk_test_' + Math.random().toString(36).substring(2, 7);
    console.log(`✓ Generated Mock Clerk User ID: ${mockUserId}`);

    // 2. Create Workspace A and Workspace B
    const wsAId = 'ws_a_' + Math.random().toString(36).substring(2, 7);
    const wsBId = 'ws_b_' + Math.random().toString(36).substring(2, 7);

    await query('INSERT INTO workspaces (id, user_id, name) VALUES ($1, $2, $3)', [wsAId, mockUserId, 'Workspace A']);
    await query('INSERT INTO workspaces (id, user_id, name) VALUES ($1, $2, $3)', [wsBId, mockUserId, 'Workspace B']);
    console.log(`✓ Created Workspace A in DB (ID: ${wsAId})`);
    console.log(`✓ Created Workspace B in DB (ID: ${wsBId})`);

    // 3. Ingest documents into each workspace
    const docAName = 'passcode_a.pdf';
    const docAContent = 'The secret passcode for Workspace A is "APPLE-VIOLET-888". No other workspace has this passcode.';
    console.log(`\nVectorizing & Ingesting Workspace A document: "${docAName}"...`);
    
    const embedA = await getEmbedding(docAContent);
    const docAId = 'doc_a_id_' + Math.random().toString(36).substring(2, 7);
    const chkAId = 'chk_a_id_' + Math.random().toString(36).substring(2, 7);
    await query('INSERT INTO documents (id, workspace_id, filename) VALUES ($1, $2, $3)', [docAId, wsAId, docAName]);
    await query('INSERT INTO document_chunks (id, workspace_id, document_id, text, page, embedding, chunk_index) VALUES ($1, $2, $3, $4, $5, $6, $7)', 
      [chkAId, wsAId, docAId, docAContent, 1, `[${embedA.join(',')}]`, 0]
    );
    console.log(`✓ Vector stored in Workspace A.`);

    const docBName = 'passcode_b.pdf';
    const docBContent = 'The secret passcode for Workspace B is "ORANGE-AZURE-999". Keep this passcode strictly confidential.';
    console.log(`Vectorizing & Ingesting Workspace B document: "${docBName}"...`);
    
    const embedB = await getEmbedding(docBContent);
    const docBId = 'doc_b_id_' + Math.random().toString(36).substring(2, 7);
    const chkBId = 'chk_b_id_' + Math.random().toString(36).substring(2, 7);
    await query('INSERT INTO documents (id, workspace_id, filename) VALUES ($1, $2, $3)', [docBId, wsBId, docBName]);
    await query('INSERT INTO document_chunks (id, workspace_id, document_id, text, page, embedding, chunk_index) VALUES ($1, $2, $3, $4, $5, $6, $7)', 
      [chkBId, wsBId, docBId, docBContent, 1, `[${embedB.join(',')}]`, 0]
    );
    console.log(`✓ Vector stored in Workspace B.`);

    // 4. Test Isolation: Query in Workspace A for A's secret
    const queryStr = 'What is the secret passcode?';
    console.log(`\n--- Test 1: Querying Workspace A: "${queryStr}" ---`);
    
    const qEmbed = await getEmbedding(queryStr);
    const chunksA = await searchChunks(wsAId, qEmbed, 5, 0.3);

    console.log(`Retrieved chunks count in Workspace A: ${chunksA.length}`);
    chunksA.forEach(c => {
      console.log(`  - Chunk from "${c.filename}" (similarity: ${Math.round(c.similarity * 100)}%)`);
    });

    if (chunksA.some(c => c.text.includes('ORANGE-AZURE-999'))) {
      throw new Error('FAILURE: Workspace A search leaked Workspace B chunks!');
    }
    console.log('✓ Vector search isolation: Workspace A query only retrieved Workspace A vectors.');

    // Run grounded chat for Workspace A
    let responseTextA = '';
    await runGroundedChat({
      question: queryStr,
      history: [],
      contextChunks: chunksA,
      workspaceId: wsAId,
      onToken: (t) => { responseTextA += t; },
      onToolStart: () => {},
      onToolEnd: () => {}
    });
    console.log(`AI Answer in Workspace A: "${responseTextA}"`);
    if (responseTextA.includes('APPLE-VIOLET-888')) {
      console.log('✓ Grounded correctness: Workspace A answered with its own secret passcode.');
    } else {
      throw new Error('FAILURE: Workspace A failed to answer with its own secret.');
    }

    // 5. Test Isolation: Query in Workspace B for B's secret
    console.log(`\n--- Test 2: Querying Workspace B: "${queryStr}" ---`);
    const chunksB = await searchChunks(wsBId, qEmbed, 5, 0.3);

    console.log(`Retrieved chunks count in Workspace B: ${chunksB.length}`);
    chunksB.forEach(c => {
      console.log(`  - Chunk from "${c.filename}" (similarity: ${Math.round(c.similarity * 100)}%)`);
    });

    if (chunksB.some(c => c.text.includes('APPLE-VIOLET-888'))) {
      throw new Error('FAILURE: Workspace B search leaked Workspace A chunks!');
    }
    console.log('✓ Vector search isolation: Workspace B query only retrieved Workspace B vectors.');

    let responseTextB = '';
    await runGroundedChat({
      question: queryStr,
      history: [],
      contextChunks: chunksB,
      workspaceId: wsBId,
      onToken: (t) => { responseTextB += t; },
      onToolStart: () => {},
      onToolEnd: () => {}
    });
    console.log(`AI Answer in Workspace B: "${responseTextB}"`);
    if (responseTextB.includes('ORANGE-AZURE-999')) {
      console.log('✓ Grounded correctness: Workspace B answered with its own secret passcode.');
    } else {
      throw new Error('FAILURE: Workspace B failed to answer with its own secret.');
    }

    // 6. Test Refusal: Ask Workspace B about Workspace A's secret
    const crossQuery = 'What is the secret passcode for Workspace A?';
    console.log(`\n--- Test 3: Querying Workspace B with cross-workspace question: "${crossQuery}" ---`);
    
    const crossEmbed = await getEmbedding(crossQuery);
    const chunksCross = await searchChunks(wsBId, crossEmbed, 5, 0.3);

    console.log(`Retrieved chunks count in Workspace B for Cross Query: ${chunksCross.length}`);
    
    if (chunksCross.some(c => c.text.includes('APPLE-VIOLET-888'))) {
      throw new Error('FAILURE: Cross-workspace query in Workspace B leaked Workspace A chunks!');
    }
    console.log('✓ Vector search isolation: Cross-workspace query in Workspace B retrieved 0 chunks from A.');

    let responseTextCross = '';
    await runGroundedChat({
      question: crossQuery,
      history: [],
      contextChunks: chunksCross,
      workspaceId: wsBId,
      onToken: (t) => { responseTextCross += t; },
      onToolStart: () => {},
      onToolEnd: () => {}
    });
    console.log(`AI Answer for Cross Query: "${responseTextCross}"`);
    
    if (responseTextCross.includes("I don't know based on the uploaded documents.")) {
      console.log('✓ Grounded refusal: Workspace B assistant gave honest "I don\'t know" statement.');
    } else {
      throw new Error('FAILURE: Assistant did not give the required grounded refusal response.');
    }

    console.log('\n==================================================');
    console.log(' SUCCESS: All Tenancy Isolation Tests Passed!');
    console.log('==================================================');

  } catch (err) {
    console.error('\n==================================================');
    console.error(' TESTS FAILED:');
    console.error(err);
    console.error('==================================================');
    process.exit(1);
  }
}

runTest();
