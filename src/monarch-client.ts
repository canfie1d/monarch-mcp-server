import axios, { AxiosInstance } from 'axios';
import { authenticator } from 'otplib';
import { QUERIES, MUTATIONS } from './graphql-queries.js';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

export interface MonarchConfig {
  email?: string;
  password?: string;
  mfaSecretKey?: string;
  sessionFile?: string;
  token?: string;
  sessionId?: string;
  csrfToken?: string;
}

interface GraphQLResponse<T = any> {
  data?: T;
  errors?: Array<{ message: string }>;
}

interface LoginResponse {
  login?: {
    token: string;
    errors?: Array<{ message: string }>;
  };
  multiFactorAuthenticate?: {
    token: string;
    errors?: Array<{ message: string }>;
  };
}

export class MonarchClient {
  private client: AxiosInstance;
  private token: string | null = null;
  private sessionId: string | null = null;
  private csrfToken: string | null = null;
  private sessionFile: string;
  private config: MonarchConfig;

  constructor(config: MonarchConfig = {}) {
    this.config = config;
    this.sessionFile = config.sessionFile || path.join(os.homedir(), '.monarch_session.json');
    
    // Check for token in config or environment variable
    if (config.token || process.env.MONARCH_TOKEN) {
      this.token = config.token || process.env.MONARCH_TOKEN || null;
    }

    // Check for cookie-based session (current production auth model)
    if (config.sessionId || process.env.MONARCH_SESSION_ID) {
      this.sessionId = config.sessionId || process.env.MONARCH_SESSION_ID || null;
    }
    if (config.csrfToken || process.env.MONARCH_CSRF_TOKEN) {
      this.csrfToken = config.csrfToken || process.env.MONARCH_CSRF_TOKEN || null;
    }
    
    this.client = axios.create({
      baseURL: 'https://api.monarch.com/graphql',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0',
        'Origin': 'https://app.monarch.com',
        'Referer': 'https://app.monarch.com/',
        'Client-Platform': 'web',
      },
    });

    // Add response interceptor for error handling
    this.client.interceptors.response.use(
      response => response,
      error => {
        if (error.response?.status === 401) {
          this.token = null;
          throw new Error('Authentication failed. Please login again.');
        }
        throw error;
      }
    );
  }

  /**
   * Login with email and password
   */
  async login(email?: string, password?: string, mfaSecretKey?: string): Promise<void> {
    const loginEmail = email || this.config.email;
    const loginPassword = password || this.config.password;
    const mfaKey = mfaSecretKey || this.config.mfaSecretKey;

    if (!loginEmail || !loginPassword) {
      throw new Error('Email and password are required for login');
    }

    try {
      const response = await this.graphqlRequest<LoginResponse>(MUTATIONS.LOGIN, {
        email: loginEmail,
        password: loginPassword,
        useWebSession: false,
      });

      if (response.login?.token) {
        this.token = response.login.token;
        await this.saveSession();
        return;
      }

      if (response.login?.errors && response.login.errors.length > 0) {
        const errorMessage = response.login.errors[0].message;
        
        // Check if MFA is required
        if (errorMessage.includes('multi-factor') || errorMessage.includes('MFA')) {
          if (!mfaKey) {
            throw new Error('MFA required. Please provide mfaSecretKey or call multiFactorAuthenticate manually.');
          }
          
          // Generate MFA token and authenticate
          const mfaToken = authenticator.generate(mfaKey);
          await this.multiFactorAuthenticate(loginEmail, loginPassword, mfaToken);
          return;
        }

        throw new Error(errorMessage);
      }

      throw new Error('Login failed: No token received');
    } catch (error) {
      if (axios.isAxiosError(error)) {
        throw new Error(`Login request failed: ${error.message}`);
      }
      throw error;
    }
  }

  /**
   * Complete multi-factor authentication
   */
  async multiFactorAuthenticate(email: string, password: string, mfaToken: string): Promise<void> {
    const response = await this.graphqlRequest<LoginResponse>(MUTATIONS.MULTI_FACTOR_AUTH, {
      email,
      password,
      token: mfaToken,
    });

    if (response.multiFactorAuthenticate?.token) {
      this.token = response.multiFactorAuthenticate.token;
      await this.saveSession();
      return;
    }

    if (response.multiFactorAuthenticate?.errors && response.multiFactorAuthenticate.errors.length > 0) {
      throw new Error(response.multiFactorAuthenticate.errors[0].message);
    }

    throw new Error('MFA failed: No token received');
  }

  /**
   * Load saved session from file
   */
  async loadSession(): Promise<boolean> {
    try {
      const data = await fs.readFile(this.sessionFile, 'utf-8');
      const session = JSON.parse(data);
      
      if (session.token && session.expiresAt && new Date(session.expiresAt) > new Date()) {
        this.token = session.token;
        return true;
      }
      
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Save current session to file
   */
  async saveSession(): Promise<void> {
    if (!this.token) {
      throw new Error('No active session to save');
    }

    const session = {
      token: this.token,
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(), // 90 days
    };

    await fs.writeFile(this.sessionFile, JSON.stringify(session, null, 2));
  }

  /**
   * Check if authenticated
   */
  isAuthenticated(): boolean {
    return this.token !== null || this.sessionId !== null;
  }

  /**
   * Make a GraphQL request
   */
  async graphqlRequest<T = any>(query: string, variables: Record<string, any> = {}): Promise<T> {
    const headers: Record<string, string> = {};
    
    if (this.sessionId) {
      headers['Cookie'] = this.csrfToken
        ? `session_id=${this.sessionId}; csrftoken=${this.csrfToken}`
        : `session_id=${this.sessionId}`;
      if (this.csrfToken) {
        headers['X-CSRFToken'] = this.csrfToken;
      }
    } else if (this.token) {
      headers['Authorization'] = `Token ${this.token}`;
    }

    try {
      const response = await this.client.post<GraphQLResponse<T>>('', {
        query,
        variables,
      }, { headers });

      if (response.data.errors && response.data.errors.length > 0) {
        throw new Error(response.data.errors.map(e => e.message).join(', '));
      }

      if (!response.data.data) {
        throw new Error('No data received from GraphQL request');
      }

      return response.data.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        throw new Error(`GraphQL request failed: ${error.response?.data?.errors?.[0]?.message || error.message}`);
      }
      throw error;
    }
  }

  /**
   * Ensure client is authenticated
   */
  private ensureAuthenticated(): void {
    if (!this.isAuthenticated()) {
      throw new Error('Not authenticated. Please login first.');
    }
  }

  // =============================================================================
  // ACCOUNT METHODS
  // =============================================================================

  async getAccounts() {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_ACCOUNTS);
  }

  async getAccountHistory(accountId: string, startDate?: string, endDate?: string) {
    this.ensureAuthenticated();
    const result: any = await this.graphqlRequest(QUERIES.GET_ACCOUNT_HISTORY, {
      accountId,
    });
    const snapshots: Array<{ date: string; signedBalance: number }> = result?.snapshotsForAccount || [];
    if (!startDate && !endDate) {
      return { snapshotsForAccount: snapshots };
    }
    // snapshotsForAccount doesn't take a date range server-side — filter here.
    const filtered = snapshots.filter((snap) => {
      if (startDate && snap.date < startDate) return false;
      if (endDate && snap.date > endDate) return false;
      return true;
    });
    return { snapshotsForAccount: filtered };
  }

  async getAccountHoldings(accountId: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_ACCOUNT_HOLDINGS, { accountId });
  }

  async getAccountTypeOptions() {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_ACCOUNT_TYPE_OPTIONS);
  }

  async createManualAccount(input: {
    displayName: string;
    type: string;
    subtype?: string;
    currentBalance: number;
    isAsset: boolean;
  }) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.CREATE_MANUAL_ACCOUNT, { input });
  }

  async updateAccount(id: string, input: {
    displayName?: string;
    currentBalance?: number;
    isHidden?: boolean;
  }) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.UPDATE_ACCOUNT, { id, input });
  }

  async deleteAccount(id: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.DELETE_ACCOUNT, { id });
  }

  async requestAccountsRefresh(accountIds?: string[]) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.REQUEST_ACCOUNTS_REFRESH, { accountIds });
  }

  // =============================================================================
  // TRANSACTION METHODS
  // =============================================================================

  async getTransactions(options: {
    limit?: number;
    offset?: number;
    startDate?: string;
    endDate?: string;
    search?: string;
    accountId?: string;
    accountIds?: string[];
    categoryIds?: string[];
    tagIds?: string[];
  } = {}) {
    this.ensureAuthenticated();
    const accounts = options.accountIds || (options.accountId ? [options.accountId] : undefined);
    const filters: Record<string, any> = {
      search: options.search || '',
    };
    if (options.startDate && options.endDate) {
      filters.startDate = options.startDate;
      filters.endDate = options.endDate;
    } else if (Boolean(options.startDate) !== Boolean(options.endDate)) {
      throw new Error('You must specify both start_date and end_date, not just one of them.');
    }
    if (accounts && accounts.length > 0) filters.accounts = accounts;
    if (options.categoryIds && options.categoryIds.length > 0) filters.categories = options.categoryIds;
    if (options.tagIds && options.tagIds.length > 0) filters.tags = options.tagIds;

    return this.graphqlRequest(QUERIES.GET_TRANSACTIONS, {
      offset: options.offset ?? 0,
      limit: options.limit ?? 100,
      orderBy: 'date',
      filters,
    });
  }

  async getTransactionDetails(id: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_TRANSACTION_DETAILS, { id });
  }

  async getTransactionSplits(transactionId: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_TRANSACTION_SPLITS, { transactionId });
  }

  async getTransactionsSummary(startDate: string, endDate: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_TRANSACTIONS_SUMMARY, {
      filters: this.buildDateFilters(startDate, endDate),
    });
  }

  async createTransaction(input: {
    amount: number;
    date: string;
    accountId: string;
    merchantName?: string;
    categoryId?: string;
    notes?: string;
  }) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.CREATE_TRANSACTION, { input });
  }

  async updateTransaction(id: string, input: {
    amount?: number;
    date?: string;
    merchantName?: string;
    categoryId?: string;
    notes?: string;
    hideFromReports?: boolean;
  }) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.UPDATE_TRANSACTION, { id, input });
  }

  async deleteTransaction(id: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.DELETE_TRANSACTION, { id });
  }

  async updateTransactionSplits(transactionId: string, splits: Array<{
    amount: number;
    categoryId?: string;
    merchantName?: string;
    notes?: string;
  }>) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.UPDATE_TRANSACTION_SPLITS, { transactionId, splits });
  }

  // =============================================================================
  // BUDGET METHODS
  // =============================================================================

  /**
   * Monarch's aggregates queries take a TransactionFilterInput rather than
   * bare date arguments. Empty arrays are included to match the web app.
   */
  private buildDateFilters(startDate: string, endDate: string) {
    return {
      search: '',
      categories: [],
      accounts: [],
      tags: [],
      startDate,
      endDate,
    };
  }

  /** Normalize a date to the first of its month (Monarch budgets are month-keyed). */
  private toMonthStart(date?: string): string {
    const d = date ? new Date(`${date}T00:00:00Z`) : new Date();
    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}-01`;
  }

  async getBudgets(startDate?: string, endDate?: string) {
    this.ensureAuthenticated();
    const start = this.toMonthStart(startDate);
    const end = this.toMonthStart(endDate ?? startDate);
    const data = await this.graphqlRequest(QUERIES.GET_BUDGETS, {
      startDate: start,
      endDate: end,
    });

    const byCategory = data?.budgetData?.monthlyAmountsByCategory ?? [];
    const budgets = byCategory.flatMap((entry: any) =>
      (entry.monthlyAmounts ?? []).map((m: any) => ({
        category: entry.category,
        month: m.month,
        budgetAmount: m.plannedCashFlowAmount,
        actualAmount: m.actualAmount,
        remainingAmount: m.remainingAmount,
      }))
    );

    return {
      budgets,
      totalsByMonth: data?.budgetData?.totalsByMonth ?? [],
    };
  }

  async setBudgetAmount(categoryId: string, amount: number, date?: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.SET_BUDGET_AMOUNT, {
      input: {
        startDate: this.toMonthStart(date),
        timeframe: 'month',
        categoryId,
        amount,
        applyToFuture: false,
      },
    });
  }

  // =============================================================================
  // CASHFLOW METHODS
  // =============================================================================

  async getCashflow(startDate: string, endDate: string) {
    this.ensureAuthenticated();
    const data = await this.graphqlRequest(QUERIES.GET_CASHFLOW, {
      filters: this.buildDateFilters(startDate, endDate),
    });
    const summary = data?.summary?.[0]?.summary ?? data?.summary?.summary ?? null;
    return {
      totalIncome: summary?.sumIncome ?? null,
      totalExpenses: summary?.sumExpense ?? null,
      savings: summary?.savings ?? null,
      savingsRate: summary?.savingsRate ?? null,
    };
  }

  async getCashflowByCategory(startDate: string, endDate: string) {
    this.ensureAuthenticated();
    const data = await this.graphqlRequest(QUERIES.GET_CASHFLOW_BY_CATEGORY, {
      filters: this.buildDateFilters(startDate, endDate),
    });
    const rows = data?.byCategory ?? [];
    return {
      byCategory: rows.map((row: any) => ({
        category: row.groupBy?.category ?? null,
        total: row.summary?.sum ?? null,
      })),
    };
  }

  async getCashflowByMerchant(startDate: string, endDate: string, limit?: number) {
    this.ensureAuthenticated();
    const data = await this.graphqlRequest(QUERIES.GET_CASHFLOW_BY_MERCHANT, {
      filters: this.buildDateFilters(startDate, endDate),
    });
    let rows = (data?.byMerchant ?? []).map((row: any) => ({
      merchant: row.groupBy?.merchant ?? null,
      total: row.summary?.sum ?? null,
      transactionCount: row.summary?.count ?? null,
    }));
    rows.sort(
      (a: any, b: any) => Math.abs(b.total ?? 0) - Math.abs(a.total ?? 0)
    );
    if (limit && limit > 0) {
      rows = rows.slice(0, limit);
    }
    return { byMerchant: rows };
  }

  // =============================================================================
  // CATEGORY & TAG METHODS
  // =============================================================================

  async getTransactionCategories() {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_TRANSACTION_CATEGORIES);
  }

  async getTransactionTags() {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_TRANSACTION_TAGS);
  }

  async createTransactionCategory(name: string, groupId?: string, icon?: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.CREATE_TRANSACTION_CATEGORY, { name, groupId, icon });
  }

  async deleteTransactionCategory(id: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.DELETE_TRANSACTION_CATEGORY, { id });
  }

  async createTransactionTag(name: string, color?: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.CREATE_TRANSACTION_TAG, { name, color });
  }

  async setTransactionTags(transactionId: string, tagIds: string[]) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.SET_TRANSACTION_TAGS, { transactionId, tagIds });
  }

  // =============================================================================
  // OTHER METHODS
  // =============================================================================

  async getRecurringTransactions(startDate?: string, endDate?: string) {
    this.ensureAuthenticated();
    // startDate/endDate are required (Date!) on the live schema — default to
    // the current calendar month, matching upstream client behavior, when
    // the caller doesn't supply an explicit range.
    if (Boolean(startDate) !== Boolean(endDate)) {
      throw new Error('You must specify both start_date and end_date, not just one of them.');
    }
    if (!startDate || !endDate) {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      const fmt = (d: Date) => d.toISOString().slice(0, 10);
      startDate = fmt(startOfMonth);
      endDate = fmt(endOfMonth);
    }
    return this.graphqlRequest(QUERIES.GET_RECURRING_TRANSACTIONS, { startDate, endDate });
  }

  async getSubscriptionDetails() {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_SUBSCRIPTION_DETAILS);
  }

  async getInstitutions() {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_INSTITUTIONS);
  }
}
