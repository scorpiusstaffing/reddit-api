const express = require('express');
const { chromium } = require('playwright');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

// Environment variables for Reddit authentication
const REDDIT_COOKIES = {
  reddit_session: process.env.REDDIT_SESSION,
  token_v2: process.env.REDDIT_TOKEN_V2,
  refresh_token: process.env.REDDIT_REFRESH_TOKEN
};

async function getBrowser() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
  
  return await chromium.launch({
    headless: true,
    executablePath,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--disable-gpu',
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--window-size=1280,720'
    ]
  });
}

async function getContext(browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
    locale: 'en-US',
    timezoneId: 'America/New_York'
  });
  
  // Bypass webdriver detection
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    window.chrome = { runtime: {} };
  });
  
  // Set cookies if available
  if (REDDIT_COOKIES.reddit_session) {
    await context.addCookies([
      { 
        name: 'reddit_session', 
        value: REDDIT_COOKIES.reddit_session, 
        domain: '.reddit.com', 
        path: '/',
        httpOnly: true,
        secure: true
      }
    ]);
    console.log('Reddit session cookie set');
  }
  
  if (REDDIT_COOKIES.token_v2) {
    await context.addCookies([
      { 
        name: 'token_v2', 
        value: REDDIT_COOKIES.token_v2, 
        domain: '.reddit.com', 
        path: '/',
        httpOnly: true,
        secure: true
      }
    ]);
    console.log('Reddit token_v2 cookie set');
  }
  
  return context;
}

// Middleware for error handling
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// GET /health - Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy',
    service: 'Reddit API',
    version: '1.0.0',
    endpoints: ['POST /post', 'POST /reply', 'GET /search'],
    environment: process.env.NODE_ENV || 'development'
  });
});

// GET / - Root endpoint
app.get('/', (req, res) => {
  res.json({ 
    status: 'Reddit API running',
    description: 'Self-hosted Reddit API using browser automation',
    endpoints: {
      'POST /post': 'Create a new post (requires subreddit, title, text)',
      'POST /reply': 'Reply to a post/comment (requires postId/commentId, text)',
      'GET /search': 'Search posts (requires q, optional subreddit)',
      'GET /health': 'Health check'
    }
  });
});

// POST /post - Create a new post
app.post('/post', asyncHandler(async (req, res) => {
  const { subreddit, title, text } = req.body;
  
  if (!subreddit || !title || !text) {
    return res.status(400).json({ 
      error: 'subreddit, title, and text are required' 
    });
  }
  
  let browser;
  try {
    console.log(`Posting to r/${subreddit}: ${title.substring(0, 50)}...`);
    browser = await getBrowser();
    const context = await getContext(browser);
    const page = await context.newPage();
    
    // Go to submit page
    await page.goto(`https://www.reddit.com/r/${subreddit}/submit`, { 
      waitUntil: 'domcontentloaded', 
      timeout: 20000 
    });
    await page.waitForTimeout(5000);
    
    // Check if we need to log in
    const loginPrompt = await page.locator('text="Log in"').first().isVisible().catch(() => false);
    if (loginPrompt) {
      throw new Error('Not logged in - Reddit authentication required');
    }
    
    // Wait for and fill title
    const titleInput = page.locator('[data-testid="post-title-textarea"] textarea, input[placeholder*="Title"]').first();
    await titleInput.waitFor({ timeout: 10000 });
    await titleInput.fill(title);
    console.log('Filled title');
    
    // Fill body text
    const bodyInput = page.locator('[data-testid="rte-editor"] div[contenteditable="true"]').first();
    await bodyInput.click();
    await bodyInput.fill(text);
    console.log('Filled body');
    
    await page.waitForTimeout(1000);
    
    // Click Post button
    const postButton = page.locator('button[type="submit"], button:has-text("Post")').first();
    await postButton.click();
    console.log('Clicked post button');
    
    await page.waitForTimeout(5000);
    
    // Check if post was successful by looking for the new post URL
    const currentUrl = page.url();
    if (currentUrl.includes('/comments/')) {
      console.log('Post created successfully');
      res.json({ success: true, url: currentUrl, message: 'Post created successfully' });
    } else {
      // Take screenshot for debugging
      await page.screenshot({ path: `/tmp/reddit-post-error.png` });
      res.json({ success: true, warning: 'Post may have been created', url: currentUrl });
    }
  } catch (err) {
    console.error('Error posting:', err.message);
    res.status(500).json({ 
      error: 'Failed to post', 
      details: err.message 
    });
  } finally {
    if (browser) await browser.close();
  }
}));

// POST /reply - Reply to a post or comment
app.post('/reply', asyncHandler(async (req, res) => {
  const { postUrl, text } = req.body;
  
  if (!postUrl || !text) {
    return res.status(400).json({ error: 'postUrl and text are required' });
  }
  
  let browser;
  try {
    console.log(`Replying to ${postUrl}: ${text.substring(0, 50)}...`);
    browser = await getBrowser();
    const context = await getContext(browser);
    const page = await context.newPage();
    
    // Go to the post
    await page.goto(postUrl, { 
      waitUntil: 'domcontentloaded', 
      timeout: 20000 
    });
    await page.waitForTimeout(5000);
    
    // Find comment box
    const commentBox = page.locator('[data-testid="comment-text-area"] div[contenteditable="true"]').first();
    await commentBox.waitFor({ timeout: 10000 });
    
    // Type comment
    await commentBox.click();
    for (const char of text) {
      await commentBox.type(char, { delay: Math.random() * 30 + 20 });
    }
    console.log('Typed reply');
    
    await page.waitForTimeout(1000);
    
    // Click Comment button
    const commentButton = page.locator('button:has-text("Comment"), button:has-text("Reply"]').first();
    await commentButton.click();
    console.log('Clicked reply button');
    
    await page.waitForTimeout(3000);
    
    res.json({ success: true, message: 'Reply posted successfully' });
  } catch (err) {
    console.error('Error replying:', err.message);
    res.status(500).json({ 
      error: 'Failed to reply', 
      details: err.message 
    });
  } finally {
    if (browser) await browser.close();
  }
}));

// GET /search - Search posts
app.get('/search', asyncHandler(async (req, res) => {
  const { q, subreddit, count = 10 } = req.query;
  
  if (!q || q.trim().length === 0) {
    return res.status(400).json({ error: 'q parameter is required' });
  }
  
  const maxCount = Math.min(parseInt(count), 25);
  
  let browser;
  try {
    console.log(`Searching Reddit for: ${q} (max ${maxCount} posts)`);
    browser = await getBrowser();
    const context = await getContext(browser);
    const page = await context.newPage();
    
    // Build search URL
    let searchUrl;
    if (subreddit) {
      searchUrl = `https://www.reddit.com/r/${subreddit}/search/?q=${encodeURIComponent(q)}&sort=new`;
    } else {
      searchUrl = `https://www.reddit.com/search/?q=${encodeURIComponent(q)}&sort=new`;
    }
    
    await page.goto(searchUrl, { 
      waitUntil: 'domcontentloaded', 
      timeout: 20000 
    });
    await page.waitForTimeout(5000);
    
    // Extract posts
    const posts = await page.evaluate((maxCount) => {
      const results = [];
      const posts = document.querySelectorAll('[data-testid="post-container"]');
      
      posts.forEach((post, index) => {
        if (index >= maxCount) return;
        
        const titleEl = post.querySelector('h3, [data-testid="post-title"]');
        const title = titleEl ? titleEl.textContent.trim() : '';
        
        const linkEl = post.querySelector('a[data-testid="post-title-link"], a[href*="/r/"]');
        const href = linkEl ? linkEl.href : '';
        
        const subredditEl = post.querySelector('a[href^="/r/"]');
        const subreddit = subredditEl ? subredditEl.textContent.trim() : '';
        
        const authorEl = post.querySelector('a[href^="/user/"]');
        const author = authorEl ? authorEl.textContent.trim() : '';
        
        const votesEl = post.querySelector('[data-testid="upvote-button"] + div, [data-click-id="upvote"] + div');
        const votes = votesEl ? votesEl.textContent.trim() : '0';
        
        if (title && href) {
          results.push({
            title,
            url: href,
            subreddit,
            author,
            votes
          });
        }
      });
      
      return results;
    }, maxCount);
    
    res.json({ 
      success: true, 
      query: q,
      subreddit: subreddit || 'all',
      count: posts.length,
      posts 
    });
  } catch (err) {
    console.error('Error searching:', err.message);
    res.status(500).json({ 
      error: 'Failed to search posts', 
      details: err.message 
    });
  } finally {
    if (browser) await browser.close();
  }
}));

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ 
    error: 'Internal server error', 
    details: err.message 
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Reddit API server running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

module.exports = app;