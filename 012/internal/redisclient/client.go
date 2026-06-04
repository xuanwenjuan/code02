package redisclient

import (
	"context"
	"time"

	"github.com/go-redis/redis/v8"
)

type Config struct {
	Addr     string
	Password string
	DB       int
}

type Client struct {
	rdb *redis.Client
	ctx context.Context
}

func NewClient(cfg Config) *Client {
	rdb := redis.NewClient(&redis.Options{
		Addr:     cfg.Addr,
		Password: cfg.Password,
		DB:       cfg.DB,
	})
	return &Client{
		rdb: rdb,
		ctx: context.Background(),
	}
}

func (c *Client) Context() context.Context {
	return c.ctx
}

func (c *Client) Redis() *redis.Client {
	return c.rdb
}

func (c *Client) Ping() error {
	return c.rdb.Ping(c.ctx).Err()
}

func (c *Client) SetBit(key string, offset int64, value int) (int64, error) {
	return c.rdb.SetBit(c.ctx, key, offset, value).Result()
}

func (c *Client) GetBit(key string, offset int64) (int64, error) {
	return c.rdb.GetBit(c.ctx, key, offset).Result()
}

func (c *Client) BitCount(key string) (int64, error) {
	return c.rdb.BitCount(c.ctx, key, nil).Result()
}

func (c *Client) BitOpOr(dest string, keys ...string) (int64, error) {
	return c.rdb.BitOpOr(c.ctx, dest, keys...).Result()
}

func (c *Client) HIncrBy(key, field string, incr int64) (int64, error) {
	return c.rdb.HIncrBy(c.ctx, key, field, incr).Result()
}

func (c *Client) HGet(key, field string) (string, error) {
	return c.rdb.HGet(c.ctx, key, field).Result()
}

func (c *Client) HGetAll(key string) (map[string]string, error) {
	return c.rdb.HGetAll(c.ctx, key).Result()
}

func (c *Client) HSet(key string, values ...interface{}) (int64, error) {
	return c.rdb.HSet(c.ctx, key, values...).Result()
}

func (c *Client) Get(key string) (string, error) {
	return c.rdb.Get(c.ctx, key).Result()
}

func (c *Client) Set(key string, value interface{}, expiration time.Duration) error {
	return c.rdb.Set(c.ctx, key, value, expiration).Err()
}

func (c *Client) Del(keys ...string) (int64, error) {
	return c.rdb.Del(c.ctx, keys...).Result()
}

func (c *Client) Exists(keys ...string) (int64, error) {
	return c.rdb.Exists(c.ctx, keys...).Result()
}

func (c *Client) IncrBy(key string, value int64) (int64, error) {
	return c.rdb.IncrBy(c.ctx, key, value).Result()
}

func (c *Client) Close() error {
	return c.rdb.Close()
}
