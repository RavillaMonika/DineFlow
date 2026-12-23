import mongoose from 'mongoose';

let isMongoConnected = false;

export function getDbMode() {
  return isMongoConnected ? 'mongodb' : 'local-fallback';
}

export async function connectDB() {
  const uri = process.env.MONGODB_URI?.trim();

  if (!uri) {
    console.log(
      '[DineFlow DB] MONGODB_URI is not set. Running with local JSON store fallback. Add MONGODB_URI to .env to connect MongoDB Atlas.'
    );
    isMongoConnected = false;
    return false;
  }

  try {
    mongoose.set('strictQuery', true);
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
    });
    isMongoConnected = true;
    console.log('[DineFlow DB] Connected to MongoDB Atlas.');

    mongoose.connection.on('disconnected', () => {
      isMongoConnected = false;
      console.warn('[DineFlow DB] MongoDB disconnected.');
    });

    return true;
  } catch (err) {
    isMongoConnected = false;
    console.error(
      '[DineFlow DB] Could not connect to MongoDB Atlas:',
      err.message
    );
    console.log('[DineFlow DB] Falling back to local JSON store.');
    return false;
  }
}
