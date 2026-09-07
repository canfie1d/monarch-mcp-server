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

  // NOTE: There is no "accountHistory" field on the current Monarch schema —
  // that was stale. The live field is snapshotsForAccount, which takes only
  // an account id and returns the full history; date-range filtering (if
  // requested) happens client-side in monarch-client.ts after the fetch.
  GET_ACCOUNT_HISTORY: `
    query GetAccountHistory($accountId: UUID!) {
      snapshotsForAccount(accountId: $accountId) {
        date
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
  // NOTE: "allTransactions" itself only takes a "filters" argument on the
  // current schema — limit/offset/orderBy live on the nested "results" field,
  // and startDate/endDate/search/accounts/categories/tags all live inside the
  // $filters variable (TransactionFilterInput), not as separate top-level
  // query variables. The old shape here (limit/offset directly on
  // allTransactions, dates inlined into a literal filters object) was stale
  // and Monarch's API rejected it outright.
  GET_TRANSACTIONS: `
    query GetTransactionsList($offset: Int, $limit: Int, $filters: TransactionFilterInput, $orderBy: TransactionOrdering) {
      allTransactions(filters: $filters) {
        totalCount
        results(offset: $offset, limit: $limit, orderBy: $orderBy) {
          ownedByUser {
            id
            displayName
          }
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

  // Monarch has no transactionsSummary field; totals come from aggregates.
  GET_TRANSACTIONS_SUMMARY: `
    query GetTransactionsPage($filters: TransactionFilterInput) {
      aggregates(filters: $filters) {
        summary {
          count
          sum
          sumIncome
          sumExpense
          avg
        }
      }
    }
  `,

  // Budget queries
  // Uses Monarch's real budget operation. There is no top-level "budgets" field
  // in Monarch's schema; budget data lives under budgetData(startMonth, endMonth).
  GET_BUDGETS: `
    query Common_GetJointPlanningData($startDate: Date!, $endDate: Date!) {
      budgetData(startMonth: $startDate, endMonth: $endDate) {
        monthlyAmountsByCategory {
          category {
            id
            name
          }
          monthlyAmounts {
            month
            plannedCashFlowAmount
            actualAmount
            remainingAmount
          }
        }
        totalsByMonth {
          month
          totalIncome {
            plannedAmount
            actualAmount
          }
          totalExpenses {
            plannedAmount
            actualAmount
          }
        }
      }
    }
  `,

  // Cashflow queries
  // Monarch has no cashflowSummary/cashflowByCategory/cashflowByMerchant fields.
  // Cashflow is served by aggregates(filters, groupBy) as used by the web app's
  // Web_GetCashFlowPage operation. Filters carry the date range.
  GET_CASHFLOW: `
    query Web_GetCashFlowPage($filters: TransactionFilterInput) {
      summary: aggregates(filters: $filters, fillEmptyValues: true) {
        summary {
          sumIncome
          sumExpense
          savings
          savingsRate
        }
      }
    }
  `,

  GET_CASHFLOW_BY_CATEGORY: `
    query Web_GetCashFlowPage($filters: TransactionFilterInput) {
      byCategory: aggregates(filters: $filters, groupBy: ["category"]) {
        groupBy {
          category {
            id
            name
            group {
              id
              name
              type
            }
          }
        }
        summary {
          sum
        }
      }
    }
  `,

  GET_CASHFLOW_BY_MERCHANT: `
    query Web_GetCashFlowPage($filters: TransactionFilterInput) {
      byMerchant: aggregates(filters: $filters, groupBy: ["merchant"]) {
        groupBy {
          merchant {
            id
            name
          }
        }
        summary {
          sum
          count
        }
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

  // NOTE: The bare "tags" field is stale — the live query is
  // householdTransactionTags (all params optional/nullable, so it's safe to
  // call with none, same as before).
  GET_TRANSACTION_TAGS: `
    query GetHouseholdTransactionTags {
      householdTransactionTags {
        id
        name
        color
        order
        transactionCount
      }
    }
  `,

  // Recurring transactions
  // NOTE: "recurringTransactions" is stale — the live field is
  // recurringTransactionItems, and startDate/endDate are REQUIRED (Date!),
  // not optional. monarch-client.ts defaults them to the current month
  // (matching upstream client behavior) when the caller doesn't supply them.
  GET_RECURRING_TRANSACTIONS: `
    query GetUpcomingRecurringTransactionItems($startDate: Date!, $endDate: Date!) {
      recurringTransactionItems(startDate: $startDate, endDate: $endDate) {
        date
        isPast
        transactionId
        amount
        amountDiff
        stream {
          id
          frequency
          amount
          isApproximate
          merchant {
            id
            name
          }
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
  // Monarch has no setBudgetAmount mutation. Budget amounts are written via
  // updateOrCreateBudgetItem (web app operation Common_UpdateBudgetItem).
  SET_BUDGET_AMOUNT: `
    mutation Common_UpdateBudgetItem($input: UpdateOrCreateBudgetItemMutationInput!) {
      updateOrCreateBudgetItem(input: $input) {
        budgetItem {
          id
          budgetAmount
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
