/**
 * GraphQL queries and mutations for Monarch Money API
 * Based on api.monarch.com GraphQL endpoint
 */

export const QUERIES = {
  // Account queries
  GET_ACCOUNTS: `
    query GetAccounts {
      accounts {
        id
        displayName
        type {
          name
          display
        }
        subtype {
          name
          display
        }
        currentBalance
        isHidden
        isAsset
        mask
        createdAt
        updatedAt
        institution {
          id
          name
          logo
        }
      }
    }
  `,

  GET_ACCOUNT_HISTORY: `
    query GetAccountHistory($accountId: UUID!, $startDate: Date, $endDate: Date) {
      accountHistory(accountId: $accountId, startDate: $startDate, endDate: $endDate) {
        date
        balance
        signedBalance
      }
    }
  `,

  GET_ACCOUNT_HOLDINGS: `
    query GetAccountHoldings($accountId: UUID!) {
      account(id: $accountId) {
        holdings {
          id
          quantity
          price
          value
          costBasis
          security {
            id
            name
            symbol
            type
          }
        }
      }
    }
  `,

  // Transaction queries
  GET_TRANSACTIONS: `
    query GetTransactions($limit: Int, $offset: Int, $startDate: Date, $endDate: Date, $search: String) {
      allTransactions(limit: $limit, offset: $offset, filters: {
        startDate: $startDate
        endDate: $endDate
        search: $search
      }) {
        results {
          id
          amount
          pending
          date
          hideFromReports
          plaidName
          notes
          isRecurring
          reviewStatus
          needsReview
          merchant {
            id
            name
          }
          category {
            id
            name
          }
          account {
            id
            displayName
          }
          tags {
            id
            name
          }
        }
      }
    }
  `,

  GET_TRANSACTION_DETAILS: `
    query GetTransactionDetails($id: UUID!) {
      transaction(id: $id) {
        id
        amount
        pending
        date
        hideFromReports
        plaidName
        notes
        isRecurring
        reviewStatus
        needsReview
        merchant {
          id
          name
          transactionCount
        }
        category {
          id
          name
          group {
            id
            name
            type
          }
        }
        account {
          id
          displayName
          type {
            name
            display
          }
        }
        tags {
          id
          name
          color
        }
        attachments {
          id
          filename
          publicId
        }
      }
    }
  `,

  GET_TRANSACTION_SPLITS: `
    query GetTransactionSplits($transactionId: UUID!) {
      transactionSplits(transactionId: $transactionId) {
        id
        amount
        category {
          id
          name
        }
        merchant {
          id
          name
        }
        notes
      }
    }
  `,

  GET_TRANSACTIONS_SUMMARY: `
    query GetTransactionsSummary($startDate: Date!, $endDate: Date!) {
      transactionsSummary(startDate: $startDate, endDate: $endDate) {
        totalIncome
        totalExpenses
        netIncome
        averageDailyBalance
      }
    }
  `,

  // Budget queries
  GET_BUDGETS: `
    query GetBudgets($startDate: Date, $endDate: Date) {
      budgets(startDate: $startDate, endDate: $endDate) {
        category {
          id
          name
          group {
            id
            name
            type
          }
        }
        budgetAmount
        actualAmount
        remainingAmount
        percentUsed
      }
    }
  `,

  // Cashflow queries
  GET_CASHFLOW: `
    query GetCashflow($startDate: Date!, $endDate: Date!) {
      cashflowSummary(startDate: $startDate, endDate: $endDate) {
        totalIncome
        totalExpenses
        savings
        savingsRate
      }
    }
  `,

  GET_CASHFLOW_BY_CATEGORY: `
    query GetCashflowByCategory($startDate: Date!, $endDate: Date!) {
      cashflowByCategory(startDate: $startDate, endDate: $endDate) {
        category {
          id
          name
        }
        income
        expenses
      }
    }
  `,

  GET_CASHFLOW_BY_MERCHANT: `
    query GetCashflowByMerchant($startDate: Date!, $endDate: Date!, $limit: Int) {
      cashflowByMerchant(startDate: $startDate, endDate: $endDate, limit: $limit) {
        merchant {
          id
          name
        }
        total
        transactionCount
      }
    }
  `,

  // Categories and tags
  GET_TRANSACTION_CATEGORIES: `
    query GetTransactionCategories {
      categories {
        id
        name
        icon
        systemCategory
        isSystemCategory
        isDisabled
        order
        group {
          id
          name
          type
        }
      }
    }
  `,

  GET_TRANSACTION_TAGS: `
    query GetTransactionTags {
      tags {
        id
        name
        color
        order
        transactionCount
      }
    }
  `,

  // Recurring transactions
  GET_RECURRING_TRANSACTIONS: `
    query GetRecurringTransactions {
      recurringTransactions {
        id
        amount
        frequency
        nextDate
        merchant {
          id
          name
        }
        category {
          id
          name
        }
        account {
          id
          displayName
        }
      }
    }
  `,

  // Subscription details
  GET_SUBSCRIPTION_DETAILS: `
    query GetSubscriptionDetails {
      subscription {
        isActive
        planName
        nextBillingDate
        cancelAtPeriodEnd
      }
    }
  `,

  // Institutions
  GET_INSTITUTIONS: `
    query GetInstitutions {
      institutions {
        id
        name
        logo
        status
        accounts {
          id
          displayName
        }
      }
    }
  `,

  // Account type options
  GET_ACCOUNT_TYPE_OPTIONS: `
    query GetAccountTypeOptions {
      accountTypes {
        name
        display
        subtypes {
          name
          display
        }
      }
    }
  `,
};

export const MUTATIONS = {
  // Authentication mutations
  LOGIN: `
    mutation Login($email: String!, $password: String!, $useWebSession: Boolean) {
      login(email: $email, password: $password, useWebSession: $useWebSession) {
        token
        errors {
          message
        }
      }
    }
  `,

  MULTI_FACTOR_AUTH: `
    mutation MultiFactorAuthenticate($email: String!, $password: String!, $token: String!) {
      multiFactorAuthenticate(email: $email, password: $password, token: $token) {
        token
        errors {
          message
        }
      }
    }
  `,

  // Transaction mutations
  CREATE_TRANSACTION: `
    mutation CreateTransaction($input: CreateTransactionInput!) {
      createTransaction(input: $input) {
        transaction {
          id
          amount
          date
          merchant {
            name
          }
          category {
            name
          }
        }
        errors {
          message
        }
      }
    }
  `,

  UPDATE_TRANSACTION: `
    mutation UpdateTransaction($id: UUID!, $input: UpdateTransactionInput!) {
      updateTransaction(id: $id, input: $input) {
        transaction {
          id
          amount
          date
          notes
        }
        errors {
          message
        }
      }
    }
  `,

  DELETE_TRANSACTION: `
    mutation DeleteTransaction($id: UUID!) {
      deleteTransaction(id: $id) {
        deleted
        errors {
          message
        }
      }
    }
  `,

  UPDATE_TRANSACTION_SPLITS: `
    mutation UpdateTransactionSplits($transactionId: UUID!, $splits: [TransactionSplitInput!]!) {
      updateTransactionSplits(transactionId: $transactionId, splits: $splits) {
        splits {
          id
          amount
        }
        errors {
          message
        }
      }
    }
  `,

  // Tag mutations
  CREATE_TRANSACTION_TAG: `
    mutation CreateTransactionTag($name: String!, $color: String) {
      createTag(name: $name, color: $color) {
        tag {
          id
          name
          color
        }
        errors {
          message
        }
      }
    }
  `,

  SET_TRANSACTION_TAGS: `
    mutation SetTransactionTags($transactionId: UUID!, $tagIds: [UUID!]!) {
      setTransactionTags(transactionId: $transactionId, tagIds: $tagIds) {
        transaction {
          id
          tags {
            id
            name
          }
        }
        errors {
          message
        }
      }
    }
  `,

  // Budget mutations
  SET_BUDGET_AMOUNT: `
    mutation SetBudgetAmount($categoryId: UUID!, $amount: Float!, $date: Date) {
      setBudgetAmount(categoryId: $categoryId, amount: $amount, date: $date) {
        budget {
          category {
            id
            name
          }
          budgetAmount
        }
        errors {
          message
        }
      }
    }
  `,

  // Category mutations
  CREATE_TRANSACTION_CATEGORY: `
    mutation CreateTransactionCategory($name: String!, $groupId: UUID, $icon: String) {
      createCategory(name: $name, groupId: $groupId, icon: $icon) {
        category {
          id
          name
          icon
        }
        errors {
          message
        }
      }
    }
  `,

  DELETE_TRANSACTION_CATEGORY: `
    mutation DeleteTransactionCategory($id: UUID!) {
      deleteCategory(id: $id) {
        deleted
        errors {
          message
        }
      }
    }
  `,

  // Account mutations
  CREATE_MANUAL_ACCOUNT: `
    mutation CreateManualAccount($input: CreateManualAccountInput!) {
      createManualAccount(input: $input) {
        account {
          id
          displayName
          currentBalance
        }
        errors {
          message
        }
      }
    }
  `,

  UPDATE_ACCOUNT: `
    mutation UpdateAccount($id: UUID!, $input: UpdateAccountInput!) {
      updateAccount(id: $id, input: $input) {
        account {
          id
          displayName
          currentBalance
        }
        errors {
          message
        }
      }
    }
  `,

  DELETE_ACCOUNT: `
    mutation DeleteAccount($id: UUID!) {
      deleteAccount(id: $id) {
        deleted
        errors {
          message
        }
      }
    }
  `,

  // Account refresh
  REQUEST_ACCOUNTS_REFRESH: `
    mutation RequestAccountsRefresh($accountIds: [UUID!]) {
      requestAccountsRefresh(accountIds: $accountIds) {
        refreshId
        errors {
          message
        }
      }
    }
  `,

  CHECK_REFRESH_STATUS: `
    query CheckRefreshStatus($refreshId: UUID!) {
      accountRefreshStatus(refreshId: $refreshId) {
        isComplete
        hasErrors
        completedAt
      }
    }
  `,
};
