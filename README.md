# Reddit API

Self-hosted Reddit API using browser automation with Playwright.

## API Endpoints

### Health Check
```bash
GET /health
```

### Create Post
```bash
POST /post
Content-Type: application/json

{
  "subreddit": "YourSubreddit",
  "title": "Your post title",
  "text": "Your post content"
}
```

### Reply to Post/Comment
```bash
POST /reply
Content-Type: application/json

{
  "postUrl": "https://www.reddit.com/r/Subreddit/comments/xxxxx/...",
  "text": "Your reply"
}
```

### Search Posts
```bash
GET /search?q=search+query&subreddit=Subreddit&count=10
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `REDDIT_SESSION` | Reddit session cookie |
| `REDDIT_TOKEN_V2` | Reddit token_v2 cookie |
| `PORT` | Server port (default: 3000) |
| `NODE_ENV` | Environment (production/development) |

## Getting Reddit Cookies

1. Log in to Reddit in Chrome
2. Open Developer Tools (F12)
3. Go to Application/Storage → Cookies → reddit.com
4. Copy values for:
   - `reddit_session`
   - `token_v2`

## Deployment

### Railway
```bash
railway login
railway init --name "reddit-api"
railway up
```

## License
MIT