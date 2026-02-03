# Architecture Documentation

## System Overview

The Monarch Money MCP Server is a TypeScript-based Model Context Protocol server that provides AI assistants with comprehensive access to Monarch Money's personal finance platform through a GraphQL API.

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                     MCP Client (Claude)                      │
│                                                               │
│  ┌────────────────────────────────────────────────────────┐ │
│  │  Natural Language Queries                               │ │
│  │  "What did I spend on groceries last month?"           │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────┬───────────────────────────────────────┘
                      │ MCP Protocol (stdio)
                      ▼
┌─────────────────────────────────────────────────────────────┐
│              Monarch Money MCP Server                        │
│                                                               │
│  ┌────────────────────────────────────────────────────────┐ │
│  │               Tool Handler Layer                        │ │
│  │  - 40+ MCP tools mapped to Monarch operations          │ │
│  │  - Input validation (Zod schemas)                      │ │
│  │  - Authentication enforcement                          │ │
│  └────────────────────────────────────────────────────────┘ │
│                      │                                        │
│  ┌────────────────────────────────────────────────────────┐ │
│  │              Monarch Client Layer                       │ │
│  │  - Session management                                  │ │
│  │  - GraphQL request builder                            │ │
│  │  - Error handling & retries                           │ │
│  │  - Response parsing                                    │ │
│  └────────────────────────────────────────────────────────┘ │
│                      │                                        │
│  ┌────────────────────────────────────────────────────────┐ │
│  │           GraphQL Queries Library                       │ │
│  │  - Pre-defined GraphQL operations                     │ │
│  │  - Mutations for write operations                     │ │
│  │  - Queries for read operations                        │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────┬───────────────────────────────────────┘
                      │ HTTPS (GraphQL)
                      ▼
┌─────────────────────────────────────────────────────────────┐
│              Monarch Money API                               │
│              (api.monarch.com/graphql)                       │
└─────────────────────────────────────────────────────────────┘
```

## Core Components

### 1. MCP Server (`index.ts`)

**Responsibility**: MCP protocol implementation and tool routing

**Key Features**:
- Implements MCP Server SDK
- Registers 40+ tools
- Routes tool calls to appropriate handlers
- Manages authentication state
- Formats responses for MCP protocol

**Tool Categories**:
- Authentication (2 tools)
- Account Management (8 tools)
- Transactions (9 tools)
- Budgets (2 tools)
- Cashflow Analysis (3 tools)
- Categories & Tags (6 tools)
- Recurring Transactions (1 tool)
- Institutions (1 tool)
- Subscription (1 tool)

### 2. Monarch Client (`monarch-client.ts`)

**Responsibility**: Monarch Money API client with authentication

**Key Features**:
- **Authentication**:
  - Email/password login
  - Multi-factor authentication (TOTP)
  - Session persistence (~90 days)
  - Automatic session loading
  
- **Session Management**:
  - Saves to `~/.monarch_session.json`
  - Automatic expiration handling
  - Token refresh logic
  
- **GraphQL Interface**:
  - Centralized GraphQL request handler
  - Error parsing and retry logic
  - Response validation
  
- **API Methods**:
  - 30+ methods covering all Monarch operations
  - Typed responses
  - Consistent error handling

### 3. GraphQL Queries (`graphql-queries.ts`)

**Responsibility**: GraphQL operation definitions

**Structure**:
```typescript
export const QUERIES = {
  // Read operations
  GET_ACCOUNTS: "...",
  GET_TRANSACTIONS: "...",
  GET_BUDGETS: "...",
  // ... etc
};

export const MUTATIONS = {
  // Write operations
  CREATE_TRANSACTION: "...",
  UPDATE_ACCOUNT: "...",
  SET_BUDGET_AMOUNT: "...",
  // ... etc
};
```

**Design Principles**:
- All queries return consistent structure
- Include error fields in responses
- Support pagination where applicable
- Minimize over-fetching

## Data Flow

### Read Operation Example: Get Transactions

```
1. User asks Claude: "Show me last month's transactions"

2. Claude calls MCP tool:
   monarch_get_transactions({
     start_date: "2025-01-01",
     end_date: "2025-01-31",
     limit: 100
   })

3. MCP Server:
   - Validates input schema
   - Checks authentication
   - Calls handleToolCall()

4. Tool Handler:
   - Calls client.getTransactions()
   - Passes validated parameters

5. Monarch Client:
   - Builds GraphQL request
   - Adds authentication header
   - Executes via axios

6. Monarch API:
   - Validates token
   - Executes query
   - Returns data

7. Response Flow:
   - Client parses GraphQL response
   - Extracts data field
   - Handles any errors
   - Returns to handler

8. MCP Server:
   - Formats as JSON string
   - Returns to Claude

9. Claude:
   - Parses response
   - Formats for user
   - Displays transactions
```

### Write Operation Example: Create Transaction

```
1. User asks: "Add a $50 coffee expense from yesterday"

2. Claude extracts details and calls:
   monarch_create_transaction({
     amount: -50.00,
     date: "2025-01-31",
     account_id: "...",
     merchant_name: "Coffee Shop",
     category_id: "..."
   })

3. Same validation flow as reads

4. Client sends mutation

5. API validates and creates

6. Response confirms creation

7. Claude confirms to user
```

## Authentication Flow

### Initial Login

```
┌─────────────┐
│   Client    │
└──────┬──────┘
       │
       │ login(email, password)
       ▼
┌─────────────────┐
│ Check if MFA    │
│ required        │
└──────┬──────────┘
       │
       ├─── No ──────────┐
       │                 │
       │ Yes             │
       ▼                 ▼
┌─────────────────┐  ┌──────────────┐
│ Generate TOTP   │  │ Receive      │
│ from secret     │  │ token        │
└──────┬──────────┘  └──────┬───────┘
       │                     │
       │ multiFactorAuth()   │
       ▼                     │
┌─────────────────┐          │
│ Receive token   │          │
└──────┬──────────┘          │
       │                     │
       └──────┬──────────────┘
              │
              │ saveSession()
              ▼
       ┌──────────────┐
       │ Session      │
       │ saved to     │
       │ ~/.monarch_  │
       │ session.json │
       └──────────────┘
```

### Subsequent Requests

```
┌─────────────┐
│   Tool      │
│   Call      │
└──────┬──────┘
       │
       │ ensureAuthenticated()
       ▼
┌──────────────┐
│ Check if     │
│ client has   │
│ token        │
└──────┬───────┘
       │
       ├─── Yes ─────┐
       │             │
       │ No          │
       ▼             │
┌──────────────┐     │
│ Load saved   │     │
│ session      │     │
└──────┬───────┘     │
       │             │
       ├─ Found ─────┤
       │             │
       │ Not found   │
       ▼             │
┌──────────────┐     │
│ Try login    │     │
│ with env     │     │
│ variables    │     │
└──────┬───────┘     │
       │             │
       └──────┬──────┘
              │
              │ Proceed with request
              ▼
```

## Error Handling Strategy

### Layers of Error Handling

1. **Input Validation** (MCP Server)
   - Zod schema validation
   - Type checking
   - Required field enforcement

2. **Authentication Errors** (Client)
   - 401: Clear token, prompt re-login
   - Session expiry: Auto-refresh attempt
   - MFA required: Generate TOTP or request manual

3. **GraphQL Errors** (Client)
   - Parse error messages from response
   - Provide actionable error messages
   - Don't expose internal details

4. **Network Errors** (Client)
   - Retry with exponential backoff (axios)
   - Connection timeout handling
   - DNS resolution errors

5. **Tool Execution Errors** (MCP Server)
   - Catch all exceptions
   - Format as MCP error response
   - Include error message

### Error Response Format

```typescript
{
  content: [
    {
      type: 'text',
      text: JSON.stringify({ error: "Error message" }, null, 2)
    }
  ],
  isError: true
}
```

## Performance Considerations

### Session Management
- Sessions cached for 90 days
- Eliminates login overhead
- Single session file per user

### GraphQL Efficiency
- Request only needed fields
- Use pagination for large datasets
- Batch operations where possible

### Connection Pooling
- Axios manages HTTP connections
- Keep-alive enabled by default
- Connection reuse

## Security Architecture

### Credentials Storage
- Environment variables (process.env)
- Session file permissions (user-only)
- No credentials in code
- MFA secrets secured

### Token Management
- Bearer token authentication
- Token in memory during runtime
- Persisted encrypted to disk
- Auto-expiration handling

### API Communication
- HTTPS only
- Modern TLS versions
- Certificate validation
- No credential logging

## Extensibility

### Adding New Tools

1. Define GraphQL query in `graphql-queries.ts`
2. Add client method in `monarch-client.ts`
3. Define tool schema in `index.ts` tools array
4. Add handler case in `handleToolCall()`
5. Update documentation

### Custom Queries

```typescript
// Add to QUERIES or MUTATIONS
NEW_OPERATION: `
  query CustomQuery($param: Type!) {
    customEndpoint(param: $param) {
      field1
      field2
    }
  }
`,

// Add client method
async customOperation(param: string) {
  this.ensureAuthenticated();
  return this.graphqlRequest(QUERIES.NEW_OPERATION, { param });
}
```

## Deployment Scenarios

### 1. Claude Desktop
- Stdio transport
- Configured via JSON
- Auto-start with Claude

### 2. Server Mode
- HTTP transport (future)
- Multiple concurrent clients
- Centralized authentication

### 3. CLI Tool
- Direct client usage
- Scripting support
- Cron jobs

## Testing Strategy

### MCP Inspector
- Interactive tool testing
- Schema validation
- Response inspection

### Unit Tests (Future)
- Client methods
- GraphQL query construction
- Error handling paths

### Integration Tests (Future)
- End-to-end flows
- Authentication scenarios
- Multi-step operations

## Monitoring & Observability

### Current Implementation
- Console error logging
- Axios request/response logging
- Authentication state tracking

### Future Enhancements
- Structured logging
- Performance metrics
- Usage analytics
- Error rate tracking

## Dependencies

### Production
- `@modelcontextprotocol/sdk`: MCP protocol implementation
- `axios`: HTTP client for GraphQL
- `zod`: Runtime type validation
- `otplib`: TOTP for MFA

### Development
- `typescript`: Type safety
- `@types/node`: Node.js types

## Configuration Management

### Environment Variables
```
MONARCH_EMAIL
MONARCH_PASSWORD
MONARCH_MFA_SECRET
```

### Session File
```json
{
  "token": "eyJ...",
  "expiresAt": "2025-05-01T12:00:00.000Z"
}
```

### MCP Configuration
```json
{
  "command": "node",
  "args": ["path/to/dist/index.js"],
  "env": { ... }
}
```

## Future Enhancements

### Planned Features
1. **Streaming responses** for large datasets
2. **Webhook support** for real-time updates
3. **Bulk operations** for batch processing
4. **Export functionality** (CSV, PDF)
5. **Advanced filtering** with custom queries
6. **Caching layer** for frequently accessed data
7. **Rate limiting** handling
8. **Multi-user support** with isolated sessions

### API Expansion
- Investment analysis tools
- Goal tracking
- Net worth projections
- Custom reports
- Data visualization support

## Maintenance

### Regular Tasks
- Update dependencies monthly
- Test against Monarch API changes
- Review and update GraphQL queries
- Monitor for deprecation notices

### Version Management
- Semantic versioning
- Changelog maintenance
- Migration guides for breaking changes

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for:
- Development setup
- Code style guidelines
- Testing requirements
- Pull request process
