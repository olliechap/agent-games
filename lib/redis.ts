import { Redis } from "@upstash/redis";

// Use Upstash Redis when env vars are set, otherwise fall back to in-memory for local dev
const hasRedis =
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN;

export const redis = hasRedis
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL!,
        token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    })
    : null;

export const isRedisEnabled = !!hasRedis;
