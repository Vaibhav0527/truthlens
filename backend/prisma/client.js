import "dotenv/config";

if (!process.env.DATABASE_URL && !process.env.NODE_TEST_CONTEXT) {
  throw Error("Missing DATABASE_URL. Configure your Supabase connection in backend/.env.");
}
const { PrismaClient } = await import("@prisma/client");
export default new PrismaClient();
