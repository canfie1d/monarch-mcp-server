# Quick Start Guide

## 1. Initial Setup

```bash
# Clone or navigate to the project
cd monarch-money-mcp

# Install dependencies
npm install

# Build the project
npm run build
```

## 2. Configure Authentication

Choose one of these methods:

### Option A: Environment Variables (Recommended)

Create a `.env` file:

```bash
MONARCH_EMAIL=your@email.com
MONARCH_PASSWORD=your_password
MONARCH_MFA_SECRET=your_mfa_secret  # Optional but recommended
```

### Option B: Manual Login

Configure without credentials and use the `monarch_login` tool manually when needed.

## 3. Configure Your MCP Client

### For Claude Desktop

Edit `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "monarch-money": {
      "command": "node",
      "args": ["/absolute/path/to/monarch-money-mcp/dist/index.js"],
      "env": {
        "MONARCH_EMAIL": "your@email.com",
        "MONARCH_PASSWORD": "your_password",
        "MONARCH_MFA_SECRET": "your_mfa_secret"
      }
    }
  }
}
```

### For Other MCP Clients

Use stdio transport with the built server:

```bash
node /path/to/monarch-money-mcp/dist/index.js
```

## 4. First Commands to Try

Once connected, try these commands:

### Check Authentication
```
Can you check if I'm authenticated with Monarch Money?
```

### View Accounts
```
Show me all my Monarch Money accounts
```

### Analyze Spending
```
What did I spend the most on last month?
```

### Check Budget
```
How am I doing on my budget this month?
```

### Recent Transactions
```
Show me my 10 most recent transactions
```

## 5. Common Tasks

### Monthly Financial Review

```
I want to review my finances for January 2025. Can you:
1. Show me my total income and expenses
2. Compare actual spending to budget by category
3. Identify my top 5 expenses
4. Calculate my savings rate
```

### Transaction Management

```
I need to categorize some transactions. Can you:
1. Find all uncategorized transactions from last week
2. Show me the merchants
3. Help me assign categories
```

### Budget Planning

```
Help me plan my budget for February:
1. Show my average spending by category over the last 3 months
2. Show my current budget amounts
3. Identify categories where I'm consistently over budget
```

## 6. Getting Your MFA Secret

The MFA secret provides seamless authentication without manual code entry:

1. Log into Monarch Money
2. Go to Settings → Security
3. Click "Enable MFA" or "Set Up Two-Factor Authentication"
4. When shown the QR code, click "Can't scan the code?"
5. Copy the text code shown (this is your MFA secret)
6. Complete MFA setup with your authenticator app
7. Use this secret in your configuration

**Important**: Keep this secret secure! It's equivalent to your password.

## 7. Testing

### Test with MCP Inspector

```bash
npm run inspector
```

This opens an interactive testing interface where you can:
- View all available tools
- Test tool calls with different parameters
- See responses and debug issues

### Manual Testing

Use the inspector to test:
1. Authentication
2. Account retrieval
3. Transaction operations
4. Budget queries

## 8. Troubleshooting

### "Not authenticated" error
- Check your credentials are correct
- Try deleting `~/.monarch_session.json` and re-authenticating
- Verify MFA secret if using auto-MFA

### "GraphQL error" messages
- Check Monarch Money API is operational
- Verify your account is active
- Ensure UUIDs are valid

### Session expired
- Sessions last ~90 days
- Re-authenticate if you see 401 errors
- Session is automatically refreshed on login

### TypeScript build errors
- Run `npm install` again
- Clear `dist/` and rebuild: `rm -rf dist && npm run build`

## 9. Advanced Usage

### Automation Scripts

Create scripts that use the MCP server:

```typescript
// Example: Monthly budget report
const accounts = await monarch_get_accounts();
const budgets = await monarch_get_budgets();
const cashflow = await monarch_get_cashflow({
  start_date: '2025-02-01',
  end_date: '2025-02-28'
});

// Generate report...
```

### Custom Categories

```typescript
// Create custom categories for your needs
await monarch_create_category({
  name: 'Side Project Expenses',
  icon: '💻'
});

await monarch_create_tag({
  name: 'Tax Deductible',
  color: '#4CAF50'
});
```

### Regular Account Refreshes

```typescript
// Keep accounts in sync
await monarch_refresh_accounts();
// Check status after a minute
// Analyze updated data
```

## 10. Best Practices

1. **Enable MFA**: Always use MFA on your Monarch Money account
2. **Secure Credentials**: Use environment variables, never commit credentials
3. **Session Management**: Let sessions persist to avoid frequent logins
4. **Error Handling**: Check for errors in responses
5. **Date Formats**: Always use YYYY-MM-DD format
6. **Pagination**: Use limit/offset for large transaction sets
7. **Categories First**: Get categories before creating/updating transactions
8. **Budget Dates**: Budget dates default to current month if not specified

## 11. Next Steps

- Read the full [README.md](README.md) for complete API documentation
- Review [evaluation.xml](evaluation.xml) for example questions
- Check the [TypeScript SDK docs](https://github.com/modelcontextprotocol/typescript-sdk) for MCP details
- Join the MCP community for support and updates

## 12. Getting Help

If you run into issues:

1. Check the troubleshooting section
2. Review error messages carefully
3. Test with MCP Inspector
4. Verify your Monarch Money account works via web
5. Open an issue with:
   - Error message
   - Steps to reproduce
   - MCP client version
   - Node.js version

Happy automating your finances! 🎉
