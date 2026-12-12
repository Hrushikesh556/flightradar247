interface MemoryEntry<T> {
  value: T;
  expiresAt: number;
}

function isValidHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function resolveUpstashConfig(): { url: string; token: string } | null {
  const rawUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
  const rawToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!rawUrl || !rawToken) return null;

  if (isValidHttpUrl(rawUrl) && !isValidHttpUrl(rawToken)) {
    return { url: rawUrl, token: rawToken };
  }

  // Handle accidentally swapped UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN
  if (isValidHttpUrl(rawToken) && !isValidHttpUrl(rawUrl)) {
    return { url: rawToken.replace(/\/+$/, ''), token: rawUrl };
  }

  return null;
}

class CacheService {
  private memory = new Map<string, MemoryEntry<unknown>>();
  private readonly upstash = resolveUpstashConfig();
  private readonly maxMemoryEntries = 600;
  private upstashDisabledUntil = 0;

  get backend(): 'upstash-redis' | 'memory' {
    return this.upstash && Date.now() >= this.upstashDisabledUntil
      ? 'upstash-redis'
      : 'memory';
  }

  async get<T>(key: string): Promise<T | null> {
    const now = Date.now();
    const local = this.memory.get(key) as MemoryEntry<T> | undefined;
    if (local) {
      if (local.expiresAt > now) {
        return local.value;
      }
      this.memory.delete(key);
    }

    if (this.upstash && now >= this.upstashDisabledUntil) {
      try {
        const res = await fetch(this.upstash.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.upstash.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(['GET', key]),
          signal: AbortSignal.timeout(2500),
        });
        if (res.ok) {
          const data = (await res.json()) as { result: string | null };
          if (data.result) {
            const parsed = JSON.parse(data.result) as T;
            this.setMemory(key, parsed, 8);
            return parsed;
          }
        } else if (res.status === 401 || res.status === 403) {
          this.upstashDisabledUntil = Date.now() + 300_000;
        }
      } catch {
        this.upstashDisabledUntil = Date.now() + 30_000;
      }
    }

    return null;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.setMemory(key, value, ttlSeconds);

    if (this.upstash && Date.now() >= this.upstashDisabledUntil) {
      try {
        const res = await fetch(this.upstash.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.upstash.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            'SET',
            key,
            JSON.stringify(value),
            'EX',
            Math.max(1, Math.round(ttlSeconds)),
          ]),
          signal: AbortSignal.timeout(2500),
        });
        if (res.status === 401 || res.status === 403) {
          this.upstashDisabledUntil = Date.now() + 300_000;
        }
      } catch {
        this.upstashDisabledUntil = Date.now() + 30_000;
      }
    }
  }

  private setMemory<T>(key: string, value: T, ttlSeconds: number) {
    if (this.memory.size >= this.maxMemoryEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey) {
        this.memory.delete(oldestKey);
      }
    }
    this.memory.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }
}

export const cacheService = new CacheService();
