import './dns-fix';
import mongoose from 'mongoose';

type Cache = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
declare global {
  // eslint-disable-next-line no-var
  var _mongoose: Cache | undefined;
}

const cached: Cache = global._mongoose ?? (global._mongoose = { conn: null, promise: null });

export async function connectDB() {
  if (cached.conn) return cached.conn;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  cached.promise ??= mongoose.connect(uri, { bufferCommands: false, serverSelectionTimeoutMS: 8000 });
  try {
    cached.conn = await cached.promise;
  } catch (err) {
    cached.promise = null;
    throw err;
  }
  return cached.conn;
}

/**
 * Executes a callback within a Mongoose transaction using session.withTransaction().
 * Handles transient transaction errors (WriteConflict, TransientTransactionError) with automatic retries.
 * Returns the result of the callback.
 * Throws if the transaction fails (automatically aborts).
 */
export async function withTransaction<T>(callback: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  await connectDB();
  const session = await mongoose.startSession();
  try {
    const result = await session.withTransaction(callback, {
      maxCommitTimeMS: 30000,
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/**
 * Creates a new session for manual transaction management.
 * Caller is responsible for starting, committing/aborting, and ending the session.
 */
export async function createSession(): Promise<mongoose.ClientSession> {
  await connectDB();
  return mongoose.startSession();
}

/**
 * Checks if an error is a transient transaction error that should be retried.
 */
export function isTransientTransactionError(err: unknown): boolean {
  if (err instanceof mongoose.mongo.MongoServerError) {
    return [251, 11600, 11602, 11603, 11604, 11605, 11606].includes(err.code as number);
  }
  if (err instanceof Error) {
    return err.name === 'WriteConflict' || err.name === 'TransientTransactionError' || err.name === 'UnknownTransactionCommitResult';
  }
  return false;
}

/**
 * Checks if an error is a duplicate key error.
 */
export function isDuplicateKeyError(err: unknown): boolean {
  return err instanceof mongoose.mongo.MongoServerError && err.code === 11000;
}
