import mongoose from "mongoose";
import dotenv from "dotenv";
import { exec } from "child_process";
import { promisify } from "util";

dotenv.config();

// ---------------------------
// ENV + CONFIG
// ---------------------------
const env = process.env.NODE_ENV || "development";
const MONGO_URI =
  env === "production" ? process.env.MONGO_URI_PROD : process.env.MONGO_URI_DEV;

const execAsync = promisify(exec);
const DEFAULT_PORT = 27017;

let isReconnecting = false;
let reconnectAttempts = 0;
const maxReconnectAttempts = 5;
const reconnectDelay = 5000;

// ---------------------------
// HELPERS
// ---------------------------
function isAtlasURI(uri) {
  try {
    const u = new URL(uri);
    return u.protocol === "mongodb+srv:";
  } catch {
    return uri.startsWith("mongodb+srv:");
  }
}

async function getMongoPort(uri) {
  try {
    const u = new URL(uri);
    return u.port || DEFAULT_PORT;
  } catch {
    return DEFAULT_PORT;
  }
}

async function isMongoDBRunning(port = DEFAULT_PORT) {
  try {
    // Use netstat if available, otherwise use ss
    const { stdout } = await execAsync(
      `command -v netstat >/dev/null 2>&1 && netstat -tuln | grep ${port} || ss -tuln | grep ${port} || true`
    );
    const isRunning = stdout.trim() !== "";
    console.log(`[DEBUG] Port check (${port}): ${isRunning ? "active" : "none"}`);
    return isRunning;
  } catch (err) {
    console.error(`[DEBUG] Port check failed: ${err.message}`);
    return false;
  }
}

// ---------------------------
// MAIN CONNECTION FUNCTION
// ---------------------------
async function connectToMongo(retries = 3, delay = 3000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const conn = await mongoose.connect(MONGO_URI, {
        maxPoolSize: 10,
        connectTimeoutMS: 6000,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 2000,
      });

      await conn.connection.db.admin().ping();
      console.log(`✅ MongoDB connected on attempt ${attempt}`);
      return true;
    } catch (err) {
      console.error(`❌ Attempt ${attempt} failed: ${err.message}`);
      if (attempt < retries) {
        console.log(`[DEBUG] Retrying in ${delay}ms...`);
        await new Promise((res) => setTimeout(res, delay));
      }
    }
  }
  console.error("❌ All connection attempts failed.");
  return false;
}

export async function connectDB(retries = 3, delay = 3000) {
  console.log(`[DEBUG] Connecting to: ${MONGO_URI}`);

  const isAtlas = isAtlasURI(MONGO_URI);
  const port = await getMongoPort(MONGO_URI);

  if (!isAtlas) {
    const running = await isMongoDBRunning(port);
    if (!running) {
      console.error(`❌ No MongoDB detected on port ${port}`);
      return false;
    }
  } else {
    console.log("[DEBUG] Skipping port check for MongoDB Atlas (SRV URI)");
  }

  return await connectToMongo(retries, delay);
}

// ---------------------------
// EVENT HANDLERS
// ---------------------------
mongoose.connection.on("connected", () => {
  console.log("✅ MongoDB connection established.");
  isReconnecting = false;
  reconnectAttempts = 0;
});

mongoose.connection.on("error", (err) => {
  console.error(`❌ MongoDB error: ${err.message}`);
});

mongoose.connection.on("disconnected", async () => {
  if (isReconnecting) return console.warn("⚠️ Reconnect already in progress.");
  if (reconnectAttempts >= maxReconnectAttempts) {
    console.error("❌ Max reconnection attempts reached. Exiting...");
    await mongoose.connection.close();
    process.exit(1);
  }

  reconnectAttempts++;
  isReconnecting = true;
  console.warn(`⚠️ Disconnected. Attempting reconnection #${reconnectAttempts}...`);

  const isAtlas = isAtlasURI(MONGO_URI);
  const port = await getMongoPort(MONGO_URI);

  const serverRunning = isAtlas ? true : await isMongoDBRunning(port);
  if (!serverRunning) {
    console.warn(`⚠️ MongoDB server not detected. Waiting ${reconnectDelay / 1000}s...`);
    setTimeout(() => reconnectToMongo(), reconnectDelay);
    return;
  }

  await reconnectToMongo();
});

async function reconnectToMongo() {
  try {
    const success = await connectDB(3, reconnectDelay * reconnectAttempts);
    if (success) console.log("✅ Reconnected successfully!");
    else console.error("❌ Reconnection failed.");
  } catch (err) {
    console.error(`❌ Reconnection error: ${err.message}`);
  } finally {
    isReconnecting = false;
  }
}

// ---------------------------
// INITIALIZER
// ---------------------------
export default async function initializeDB() {
  try {
    const success = await connectDB();
    if (!success) {
      console.error("❌ Failed to connect to MongoDB after retries.");
      return false;
    }
    return true;
  } catch (err) {
    console.error(`❌ Initial connection error: ${err.message}`);
    return false;
  }
}
