import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongoServer;
let isConnected = false;

export default async function globalSetup() {
  console.log('🚀 Setting up MongoDB Memory Server...');
  
  // Prevent multiple connections
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  
  global.__MONGO_URI__ = uri;
  global.__MONGO_SERVER__ = mongoServer;
  
  try {
    await mongoose.connect(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 45000,
    });
    isConnected = true;
    console.log('✅ MongoDB Memory Server ready');
  } catch (error) {
    console.error('❌ MongoDB connection failed:', error);
    throw error;
  }
}

export async function globalTeardown() {
  // Cleanup in correct order
  if (mongoose.connection.readyState === 1) {
    await mongoose.disconnect();
    isConnected = false;
  }
  
  if (global.__MONGO_SERVER__) {
    await global.__MONGO_SERVER__.stop();
  }
  
  console.log('✅ MongoDB Memory Server stopped');
}