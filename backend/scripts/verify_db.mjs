import "dotenv/config";
import pg from "../prisma/client.js";

const tables = await pg.$queryRawUnsafe(
  "SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
);
const ext = await pg.$queryRawUnsafe(
  "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'"
);
const idx = await pg.$queryRawUnsafe(
  "SELECT tablename, indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename, indexname"
);

console.log("TABLES:", JSON.stringify(tables));
console.log("PGVECTOR:", JSON.stringify(ext));
console.log("INDEX_COUNT:", idx.length);
console.log("INDEXES:", JSON.stringify(idx));
await pg.$disconnect();
