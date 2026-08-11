import Redis from 'ioredis';
export declare class RedisClient {
    private readonly url;
    private client;
    constructor(url?: string);
    connect(): Promise<Redis>;
    get instance(): Redis | null;
}
