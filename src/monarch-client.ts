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
    return this.graphqlRequest(QUERIES.GET_ACCOUNT_HISTORY, {
      accountId,
      startDate,
      endDate,
    });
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
  } = {}) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_TRANSACTIONS, options);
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
    return this.graphqlRequest(QUERIES.GET_TRANSACTIONS_SUMMARY, { startDate, endDate });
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

  async getBudgets(startDate?: string, endDate?: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_BUDGETS, { startDate, endDate });
  }

  async setBudgetAmount(categoryId: string, amount: number, date?: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(MUTATIONS.SET_BUDGET_AMOUNT, { categoryId, amount, date });
  }

  // =============================================================================
  // CASHFLOW METHODS
  // =============================================================================

  async getCashflow(startDate: string, endDate: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_CASHFLOW, { startDate, endDate });
  }

  async getCashflowByCategory(startDate: string, endDate: string) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_CASHFLOW_BY_CATEGORY, { startDate, endDate });
  }

  async getCashflowByMerchant(startDate: string, endDate: string, limit?: number) {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_CASHFLOW_BY_MERCHANT, { startDate, endDate, limit });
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

  async getRecurringTransactions() {
    this.ensureAuthenticated();
    return this.graphqlRequest(QUERIES.GET_RECURRING_TRANSACTIONS);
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
