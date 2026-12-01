const os = require('os')

const {
  checkConnection,
  SelectAll,
  Query,
  Transaction,
} = require('../database/util/queries.util')
const { broadcastUpdates } = require('../startup/socket.startup')

const {
  formatMemoryUsage,
  formatTime,
  DataModeling,
  getUserFullName,
} = require('../util/helper.util')

const { Master } = require('../database/model/Master')

const { Accounting } = require('../database/model/Accounting')

const { SQLQueryBuilder } = require('../util/helper.util')

const { getTenantPool } = require('../database/util/tenantConnection.util')

const {
  assertEditableDocument,
  sendJournalLockError,
  isPostedState,
} = require('../util/journalLock.util')

const {
  assertPostedSafeEdit,
  applyPostedSafeEdit,
} = require('../util/postedSafeEdit.util')
const {
  moneyEqual,
  numericKey,
  itemsEquivalentFromDb,
  journalsEquivalentFromDb,
} = require('../util/documentDiff.util')

const {
  getIdempotencyKey,
  claimIdempotencyKey,
  linkIdempotencyKey,
} = require('../util/idempotency.util')

const { notifyFromController } = require('../services/notification/notifyFromController')
const {
  findPeriodForDateKey,
  assertPeriodIsOpen,
  getPeriodKeyForDate,
} = require('../util/accountingPeriod.util')

const { generateDocumentId } = require('../util/sequence.util')

const sql = new SQLQueryBuilder()

require('dotenv').config()

const getReceipts = async (req, res, next) => {
  try {
    const { offset, limit, dateFrom, dateTo } = req.query
    const shouldPaginate = offset !== undefined && limit !== undefined
    const offsetNum = shouldPaginate ? Math.max(0, parseInt(offset, 10) || 0) : 0
    const limitNum = shouldPaginate
      ? Math.max(1, Math.min(100, parseInt(limit, 10) || 10))
      : null

    let baseQuery = sql
      .select([
        { col: Accounting.receipts.selectOptionColumns.id, as: 'id' },

        { col: Master.customers.selectOptionColumns.name, as: 'customer' },

        {
          col: Accounting.receipts.selectOptionColumns.document_reference,
          as: 'doc_ref',
        },

        {
          col: Accounting.receipts.selectOptionColumns.collection_date,
          as: 'collection_date',
        },

        { col: Accounting.receipts.selectOptionColumns.mode_of_payment, as: 'mode' },

        { col: Accounting.receipts.selectOptionColumns.bank_name, as: 'bank_name' },

        {
          col: Accounting.receipts.selectOptionColumns.check_number,
          as: 'check_number',
        },

        { col: Accounting.receipts.selectOptionColumns.remarks, as: 'remarks' },

        {
          col: Accounting.receipts.selectOptionColumns.total_amount_due,
          as: 'amount_due',
        },

        { col: Accounting.receipts.selectOptionColumns.state, as: 'state' },
      ])

      .from(Accounting.receipts.tablename)

      .innerJoin(
        Master.customers.tablename,
        Accounting.receipts.selectOptionColumns.customer_id,
        Master.customers.selectOptionColumns.id,
      )

      .build()

    // Build WHERE clause for date filters
    let whereClause = ''
    const dateParams = []

    if (dateFrom) {
      whereClause += ` WHERE ${Accounting.receipts.selectOptionColumns.collection_date} >= ?`
      dateParams.push(dateFrom)
    }

    if (dateTo) {
      if (whereClause) {
        whereClause += ` AND ${Accounting.receipts.selectOptionColumns.collection_date} <= ?`
      } else {
        whereClause += ` WHERE ${Accounting.receipts.selectOptionColumns.collection_date} <= ?`
      }
      dateParams.push(dateTo)
    }

    const queryWithWhere = baseQuery + whereClause

    // Build pagination params
    const queryParams = [...dateParams]
    if (shouldPaginate) {
      queryParams.push(limitNum)
      queryParams.push(offsetNum)
    }

    const paginatedQuery = shouldPaginate
      ? `${queryWithWhere} ORDER BY ${Accounting.receipts.selectOptionColumns.id} DESC LIMIT ? OFFSET ?`
      : `${queryWithWhere} ORDER BY ${Accounting.receipts.selectOptionColumns.id} DESC`

    let receipts = await Query(paginatedQuery, queryParams, [
      Accounting.receipts.prefix_,
      Master.customers.prefix_,
    ])

    res.status(200).json({
      success: true,

      message: 'Receipts retrieved successfully',

      data: receipts,

      count: receipts.length,

      offset: offsetNum,

      limit: limitNum,

      hasMore: shouldPaginate ? receipts.length === limitNum : false,

      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error('Error fetching receipts:', error)

    return res.status(500).json({
      success: false,

      message: 'Server error while fetching receipts',

      error:
        process.env.NODE_ENV === 'development'
          ? error.message
          : 'Internal server error',
    })
  }
}

const getAllReceipts = async (req, res, next) => {
  const { receipt_id } = req.params

  const receiptId = receipt_id

  try {
    const receipts_query = sql
      .select([
        { col: Accounting.receipts.selectOptionColumns.id, as: 'id' },

        {
          col: Accounting.receipts.selectOptionColumns.customer_id,
          as: 'customer_id',
        },

        { col: Master.customers.selectOptionColumns.name, as: 'customer' },

        {
          col: Master.customers_information.selectOptionColumns.address,
          as: 'customer_address',
        },

        {
          col: Master.customers_information.selectOptionColumns.tin,
          as: 'customer_tin',
        },

        {
          col: Accounting.receipts.selectOptionColumns.document_reference,
          as: 'doc_ref',
        },

        {
          col: Accounting.receipts.selectOptionColumns.collection_date,
          as: 'collection_date',
        },

        { col: Accounting.receipts.selectOptionColumns.mode_of_payment, as: 'mode' },

        { col: Accounting.receipts.selectOptionColumns.bank_name, as: 'bank_name' },

        {
          col: Accounting.receipts.selectOptionColumns.check_number,
          as: 'check_number',
        },

        { col: Accounting.receipts.selectOptionColumns.remarks, as: 'remarks' },

        {
          col: Accounting.receipts.selectOptionColumns.total_amount_due,
          as: 'amount_due',
        },

        { col: Accounting.receipts.selectOptionColumns.state, as: 'state' },
      ])

      .from(Accounting.receipts.tablename)

      .innerJoin(
        Master.customers.tablename,
        Accounting.receipts.selectOptionColumns.customer_id,
        Master.customers.selectOptionColumns.id,
      )

      .leftJoin(
        Master.customers_information.tablename,
        `${Master.customers_information.tablename}.${Master.customers_information.selectOptionColumns.customer_id}`,
        `${Master.customers.tablename}.${Master.customers.selectOptionColumns.id}`,
      )

      .where(Accounting.receipts.selectOptionColumns.id)

      .build()

    let receipts = await Query(
      receipts_query,
      [receiptId],
      [
        Accounting.receipts.prefix_,
        Master.customers.prefix_,
        Master.customers_information.prefix_,
      ],
    )
    // Ensure customer address/tin are non-null strings for PDFs
    receipts = (receipts || []).map((r) => ({
      ...r,
      customer_address: r.customer_address || '',
      customer_tin: r.customer_tin || '',
    }))

    const receipts_items_query = sql
      .select([
        { col: Accounting.receipt_items.selectOptionColumns.id, as: 'id' },

        {
          col: Accounting.receipt_items.selectOptionColumns.product_service,
          as: 'product_service_id',
        },

        {
          col: Master.products_service.selectOptionColumns.name,
          as: 'product_service_name',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.charts_of_accounts,
          as: 'charts_of_accounts_id',
        },

        {
          col: Master.charts_of_accounts.selectOptionColumns.name,
          as: 'charts_of_accounts_name',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.description,
          as: 'description',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.quantity,
          as: 'quantity',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.sales_price,
          as: 'sales_price',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.discount,
          as: 'discount',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.discount_type,
          as: 'discount_type',
        },

        { col: Accounting.receipt_items.selectOptionColumns.vat, as: 'vat_id' },

        { col: Master.vat.selectOptionColumns.code, as: 'vat_code' },

        { col: Master.vat.selectOptionColumns.name, as: 'vat_name' },

        { col: Master.vat.selectOptionColumns.rate, as: 'vat_rate' },

        {
          col: Accounting.receipt_items.selectOptionColumns.withholding_tax,
          as: 'withholding_tax_id',
        },

        {
          col: Master.withholding_tax.selectOptionColumns.code,
          as: 'withholding_tax_code',
        },

        {
          col: Master.withholding_tax.selectOptionColumns.name,
          as: 'withholding_tax_name',
        },

        {
          col: Master.withholding_tax.selectOptionColumns.rate,
          as: 'withholding_tax_rate',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.responsibility_center,
          as: 'responsibility_center',
        },
      ])

      .from(Accounting.receipt_items.tablename)

      .innerJoin(
        Master.vat.tablename,
        Accounting.receipt_items.selectOptionColumns.vat,
        Master.vat.selectOptionColumns.id,
      )

      .innerJoin(
        Master.withholding_tax.tablename,
        Accounting.receipt_items.selectOptionColumns.withholding_tax,
        Master.withholding_tax.selectOptionColumns.id,
      )

      .leftJoin(
        Master.products_service.tablename,
        Accounting.receipt_items.selectOptionColumns.product_service,
        Master.products_service.selectOptionColumns.id,
      )

      .innerJoin(
        Master.charts_of_accounts.tablename,
        Accounting.receipt_items.selectOptionColumns.charts_of_accounts,
        Master.charts_of_accounts.selectOptionColumns.id,
      )

      .where(Accounting.receipt_items.selectOptionColumns.receipts_id)

      .build()

    let receipts_items = await Query(
      receipts_items_query,
      [receiptId],
      [Accounting.receipt_items.prefix_],
    )

    const receipts_journal_query = sql
      .select([
        { col: Accounting.journal_entries.selectOptionColumns.id, as: 'id' },

        { col: Accounting.journal_entries.selectOptionColumns.coa_id, as: 'coa_id' },

        {
          col: Master.charts_of_accounts.selectOptionColumns.name,
          as: 'charts_of_accounts_name',
        },

        { col: Accounting.journal_entries.selectOptionColumns.type, as: 'type' },

        { col: Accounting.journal_entries.selectOptionColumns.amount, as: 'amount' },

        {
          col: Accounting.journal_entries.selectOptionColumns.responsibility_center,
          as: 'responsibility_center',
        },
      ])

      .from(Accounting.journal_entries.tablename)

      .innerJoin(
        Master.charts_of_accounts.tablename,
        Accounting.journal_entries.selectOptionColumns.coa_id,
        Master.charts_of_accounts.selectOptionColumns.id,
      )

      .where(Accounting.journal_entries.selectOptionColumns.db_name)

      .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)

      .build()

    let receipts_journal = await Query(
      receipts_journal_query,
      ['receipts', receiptId],
      [Accounting.journal_entries.prefix_],
    )

    const receipts_attachments_query = sql
      .select([
        { col: Accounting.receipt_attachments.selectOptionColumns.id, as: 'id' },

        // File column excluded for lazy loading - fetch separately via attachments endpoint
        // { col: Accounting.receipt_attachments.selectOptionColumns.file, as: 'file' },

        { col: Accounting.receipt_attachments.selectOptionColumns.name, as: 'name' },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.remarks,
          as: 'remarks',
        },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.uploaded_by,
          as: 'uploaded_by',
        },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.uploaded_date,
          as: 'uploaded_date',
        },
      ])

      .from(Accounting.receipt_attachments.tablename)

      .where(Accounting.receipt_attachments.selectOptionColumns.receipt_id)

      .build()

    let receipts_attachments = await Query(
      receipts_attachments_query,
      [receiptId],
      [Accounting.receipt_attachments.prefix_],
    )

    res.status(200).json({
      success: true,

      message: 'Receipts retrieved successfully',

      data: receipts,

      items: receipts_items,

      journal: receipts_journal,

      attachments: receipts_attachments,

      count: receipts.length,

      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error('Error fetching receipts:', error)

    return res.status(500).json({
      success: false,

      message: 'Server error while fetching receipts',

      error:
        process.env.NODE_ENV === 'development'
          ? error.message
          : 'Internal server error',
    })
  }
}

const getReceiptAttachments = async (req, res, next) => {
  const { receipt_id } = req.params

  const receiptId = receipt_id

  try {
    const receipts_attachments_query = sql
      .select([
        { col: Accounting.receipt_attachments.selectOptionColumns.id, as: 'id' },

        { col: Accounting.receipt_attachments.selectOptionColumns.file, as: 'file' },

        { col: Accounting.receipt_attachments.selectOptionColumns.name, as: 'name' },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.remarks,
          as: 'remarks',
        },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.uploaded_by,
          as: 'uploaded_by',
        },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.uploaded_date,
          as: 'uploaded_date',
        },
      ])

      .from(Accounting.receipt_attachments.tablename)

      .where(Accounting.receipt_attachments.selectOptionColumns.receipt_id)

      .build()

    let receipts_attachments = await Query(
      receipts_attachments_query,
      [receiptId],
      [Accounting.receipt_attachments.prefix_],
    )

    res.status(200).json({
      success: true,

      message: 'Receipt attachments retrieved successfully',

      attachments: receipts_attachments,

      count: receipts_attachments.length,

      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error('Error fetching receipt attachments:', error)

    return res.status(500).json({
      success: false,

      message: 'Server error while fetching receipt attachments',

      error:
        process.env.NODE_ENV === 'development'
          ? error.message
          : 'Internal server error',
    })
  }
}

const getPrintReceipts = async (req, res, next) => {
  const { receipt_id } = req.params

  const { copyType } = req.query

  const receiptIds = receipt_id
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '')


  if (receiptIds.length === 0) {
    return res.status(400).json({
      success: false,

      message: 'Invalid receipt IDs provided',

      timestamp: new Date().toISOString(),
    })
  }

  try {
    const company_query =
      sql
        .select([
          { col: Master.master_company.selectOptionColumns.company_id, as: 'id' },

          {
            col: Master.master_company.selectOptionColumns.company_name,
            as: 'company_name',
          },

          { col: Master.master_company.selectOptionColumns.logo, as: 'logo' },

          { col: Master.master_company.selectOptionColumns.address, as: 'address' },

          { col: Master.master_company.selectOptionColumns.tin, as: 'tin' },

          { col: Master.master_company.selectOptionColumns.website, as: 'website' },

          { col: Master.master_company.selectOptionColumns.email, as: 'email' },

          { col: Master.master_company.selectOptionColumns.phone, as: 'phone' },

          { col: Master.master_company.selectOptionColumns.status, as: 'status' },
        ])

        .from(Master.master_company.tablename)

        .build() + ' LIMIT 1'

    let company = await Query(company_query, [], [Master.master_company.prefix_])

    company = company && company.length > 0 ? company[0] : null

    const receipts_query = sql
      .select([
        { col: Accounting.receipts.selectOptionColumns.id, as: 'id' },

        {
          col: Accounting.receipts.selectOptionColumns.customer_id,
          as: 'customer_id',
        },

        { col: Master.customers.selectOptionColumns.name, as: 'customer' },

        {
          col: Accounting.receipts.selectOptionColumns.document_reference,
          as: 'doc_ref',
        },

        {
          col: Accounting.receipts.selectOptionColumns.collection_date,
          as: 'collection_date',
        },

        { col: Accounting.receipts.selectOptionColumns.mode_of_payment, as: 'mode' },

        { col: Accounting.receipts.selectOptionColumns.bank_name, as: 'bank_name' },

        {
          col: Accounting.receipts.selectOptionColumns.check_number,
          as: 'check_number',
        },

        { col: Accounting.receipts.selectOptionColumns.remarks, as: 'remarks' },

        {
          col: Accounting.receipts.selectOptionColumns.total_amount_due,
          as: 'amount_due',
        },

        { col: Accounting.receipts.selectOptionColumns.state, as: 'state' },

        {
          col: Accounting.receipts.selectOptionColumns.created_by,
          as: 'created_by',
        },

        {
          col: Accounting.receipts.selectOptionColumns.checked_by,
          as: 'checked_by',
        },

        {
          col: Accounting.receipts.selectOptionColumns.approved_by,
          as: 'approved_by',
        },
      ])

      .from(Accounting.receipts.tablename)

      .innerJoin(
        Master.customers.tablename,
        Accounting.receipts.selectOptionColumns.customer_id,
        Master.customers.selectOptionColumns.id,
      )

      .leftJoin(
        Master.customers_information.tablename,
        `${Master.customers_information.tablename}.${Master.customers_information.selectOptionColumns.customer_id}`,
        `${Master.customers.tablename}.${Master.customers.selectOptionColumns.id}`,
      )

      .whereIn(Accounting.receipts.selectOptionColumns.id, receiptIds)

      .build()

    let receipts = await Query(
      receipts_query,
      [...receiptIds],
      [
        Accounting.receipts.prefix_,
        Master.customers.prefix_,
        Master.customers_information.prefix_,
      ],
    )

    // Resolve signer usernames to full names for the PDF signature block
    const signerConn = await getTenantPool().getConnection()
    try {
      await Promise.all(
        receipts.map(async (r) => {
          r.created_by = await getUserFullName(r.created_by, signerConn, Master)
          r.checked_by = await getUserFullName(r.checked_by, signerConn, Master)
          r.approved_by = await getUserFullName(r.approved_by, signerConn, Master)
        }),
      )
    } finally {
      signerConn.release()
    }

    const receipts_items_query = sql
      .select([
        { col: Accounting.receipt_items.selectOptionColumns.id, as: 'id' },

        {
          col: Accounting.receipt_items.selectOptionColumns.receipts_id,
          as: 'receipts_id',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.product_service,
          as: 'product_service_id',
        },

        {
          col: Master.products_service.selectOptionColumns.name,
          as: 'product_service_name',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.charts_of_accounts,
          as: 'charts_of_accounts_id',
        },

        {
          col: Master.charts_of_accounts.selectOptionColumns.name,
          as: 'charts_of_accounts_name',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.description,
          as: 'description',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.quantity,
          as: 'quantity',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.sales_price,
          as: 'sales_price',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.discount,
          as: 'discount',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.discount_type,
          as: 'discount_type',
        },

        { col: Master.vat.selectOptionColumns.rate, as: 'vat_rate' },

        {
          col: Master.withholding_tax.selectOptionColumns.rate,
          as: 'withholding_tax_rate',
        },

        {
          col: Accounting.receipt_items.selectOptionColumns.responsibility_center,
          as: 'responsibility_center',
        },
      ])

      .from(Accounting.receipt_items.tablename)

      .innerJoin(
        Master.vat.tablename,
        Accounting.receipt_items.selectOptionColumns.vat,
        Master.vat.selectOptionColumns.id,
      )

      .innerJoin(
        Master.withholding_tax.tablename,
        Accounting.receipt_items.selectOptionColumns.withholding_tax,
        Master.withholding_tax.selectOptionColumns.id,
      )

      .leftJoin(
        Master.products_service.tablename,
        Accounting.receipt_items.selectOptionColumns.product_service,
        Master.products_service.selectOptionColumns.id,
      )

      .innerJoin(
        Master.charts_of_accounts.tablename,
        Accounting.receipt_items.selectOptionColumns.charts_of_accounts,
        Master.charts_of_accounts.selectOptionColumns.id,
      )

      .whereIn(Accounting.receipt_items.selectOptionColumns.receipts_id, receiptIds)

      .build()

    let receipts_items = await Query(
      receipts_items_query,
      [...receiptIds],
      [Accounting.receipt_items.prefix_],
    )

    const receipts_journal_query = sql
      .select([
        { col: Accounting.journal_entries.selectOptionColumns.id, as: 'id' },

        { col: Accounting.journal_entries.selectOptionColumns.db_id, as: 'db_id' },

        { col: Accounting.journal_entries.selectOptionColumns.coa_id, as: 'coa_id' },

        {
          col: Master.charts_of_accounts.selectOptionColumns.name,
          as: 'charts_of_accounts_name',
        },

        { col: Accounting.journal_entries.selectOptionColumns.type, as: 'type' },

        { col: Accounting.journal_entries.selectOptionColumns.amount, as: 'amount' },

        {
          col: Accounting.journal_entries.selectOptionColumns.responsibility_center,
          as: 'responsibility_center',
        },
      ])

      .from(Accounting.journal_entries.tablename)

      .innerJoin(
        Master.charts_of_accounts.tablename,
        Accounting.journal_entries.selectOptionColumns.coa_id,
        Master.charts_of_accounts.selectOptionColumns.id,
      )

      .where(Accounting.journal_entries.selectOptionColumns.db_name)

      .whereIn(Accounting.journal_entries.selectOptionColumns.db_id, receiptIds)

      .build()

    let receipts_journal = await Query(
      receipts_journal_query,
      ['receipts', ...receiptIds],
      [Accounting.journal_entries.prefix_],
    )

    const receipts_attachments_query = sql
      .select([
        { col: Accounting.receipt_attachments.selectOptionColumns.id, as: 'id' },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.receipt_id,
          as: 'receipt_id',
        },

        { col: Accounting.receipt_attachments.selectOptionColumns.file, as: 'file' },

        { col: Accounting.receipt_attachments.selectOptionColumns.name, as: 'name' },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.remarks,
          as: 'remarks',
        },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.uploaded_by,
          as: 'uploaded_by',
        },

        {
          col: Accounting.receipt_attachments.selectOptionColumns.uploaded_date,
          as: 'uploaded_date',
        },
      ])

      .from(Accounting.receipt_attachments.tablename)

      .whereIn(
        Accounting.receipt_attachments.selectOptionColumns.receipt_id,
        receiptIds,
      )

      .build()

    let receipts_attachments = await Query(
      receipts_attachments_query,
      [...receiptIds],
      [Accounting.receipt_attachments.prefix_],
    )

    // Fetch customers_information for all involved customers and build a map
    const customerIds = Array.from(
      new Set(receipts.map((r) => r.customer_id).filter(Boolean)),
    )
    let customersInfoMap = {}
    if (customerIds.length > 0) {
      const placeholders = customerIds.map(() => '?').join(',')
      const customers_info_query = `SELECT ${Master.customers_information.selectOptionColumns.customer_id} AS customer_id, ${Master.customers_information.selectOptionColumns.address} AS address, ${Master.customers_information.selectOptionColumns.tin} AS tin FROM ${Master.customers_information.tablename} WHERE ${Master.customers_information.selectOptionColumns.customer_id} IN (${placeholders})`

      let customers_info_rows = await Query(
        customers_info_query,
        [...customerIds],
        [Master.customers_information.prefix_],
      )

      customers_info_rows = customers_info_rows || []

      customersInfoMap = customers_info_rows.reduce((acc, row) => {
        acc[row.customer_id] = { address: row.address || '', tin: row.tin || '' }
        return acc
      }, {})
    }
    // Group items, journal, and attachments by receipt ID

    const groupedData = receipts.map((receipt) => {
      // merge customer info from customers_information map if present
      const ci = customersInfoMap[receipt.customer_id]
      if (ci) {
        receipt.customer_address = ci.address || receipt.customer_address || ''
        receipt.customer_tin = ci.tin || receipt.customer_tin || ''
      } else {
        receipt.customer_address = receipt.customer_address || ''
        receipt.customer_tin = receipt.customer_tin || ''
      }
      const receiptItems = receipts_items.filter(
        (item) => item.receipts_id === receipt.id,
      )

      // Filter journal entries: exclude for customer copies, include for internal copies

      const receiptJournal =
        copyType === 'customer'
          ? [] // No journal entries for customer copies
          : receipts_journal.filter(
              (entry) => String(entry.db_id) === String(receipt.id),
            )

      // Map items to PDF expected format

      const mappedItems = receiptItems.map((item) => {
        const quantity = parseFloat(item.quantity || 1)

        const salesPrice = parseFloat(item.sales_price || 0)

        const discount = parseFloat(item.discount || 0)

        const vatRate = parseFloat(item.vat_rate || 0)

        const whtRate = parseFloat(item.withholding_tax_rate || 0)

        const totalPrice = salesPrice * quantity

        const discountAmount =
          String(item.discount_type || 'PERCENT').toUpperCase() === 'PERCENT'
            ? totalPrice * (discount / 100)
            : discount

        const discountedPrice = totalPrice - discountAmount

        const vatAmount = discountedPrice * (vatRate / 100)

        const whtAmount = discountedPrice * (whtRate / 100)

        const amountDue = discountedPrice + vatAmount - whtAmount

        return {
          id: item.id,

          product_name: item.product_service_name || '—',

          description: item.description || '—',

          unit: 'pcs', // Default unit since not in DB

          quantity: quantity,

          purchase_price: salesPrice,

          total_price: totalPrice,

          discount_amount: discountAmount,

          vat_percentage: vatRate,

          vat_amount: vatAmount,

          wht_percentage: whtRate,

          wht_amount: whtAmount,

          amount_due: amountDue,

          vatable_sales: vatRate > 0 ? discountedPrice : 0,

          vat_exempt_sales: vatRate === 0 ? discountedPrice : 0,

          zero_rated_sales: 0,
        }
      })

      // Map journal to PDF expected format

      const mappedJournal = receiptJournal.map((entry) => {
        const isDebit = entry.type === 'DEBIT'


        const mapped = {
          id: entry.id,

          account_name: entry.charts_of_accounts_name || '—',

          responsibility_center: entry.responsibility_center || 'Unassigned',

          debit: isDebit ? parseFloat(entry.amount || 0) : 0,

          credit: !isDebit ? parseFloat(entry.amount || 0) : 0,
        }

        return mapped
      })

      return {
        ...receipt,

        items: mappedItems,

        journal: mappedJournal,

        attachments: receipts_attachments.filter(
          (att) => att.receipt_id === receipt.id,
        ),

        company: company,
      }
    })


    res.status(200).json({
      success: true,

      message: 'Receipts retrieved successfully',

      company: company,

      data: groupedData,

      count: groupedData.length,

      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error('Error fetching receipts:', error)

    return res.status(500).json({
      success: false,

      message: 'Server error while fetching receipts',

      error:
        process.env.NODE_ENV === 'development'
          ? error.message
          : 'Internal server error',
    })
  }
}

const createReceipts = async (req, res, next) => {
  try {
    const {
      customer_id,

      document_reference,

      payment_date,

      mode_of_payment,

      bank_name,

      check_number,

      remarks,

      total_amount_due,

      created_by,

      checked_by,

      approved_by,

      receipt_items,

      journal_entries,

      attachments,
    } = req.body


    if (
      !customer_id ||
      !payment_date ||
      !mode_of_payment ||
      !total_amount_due ||
      !created_by
    ) {
      return res.status(400).json({
        success: false,

        message: 'All fields are required',
      })
    }

    const idempotencyKey = getIdempotencyKey(req)
    if (!idempotencyKey) {
      return res.status(400).json({
        success: false,
        message: 'Idempotency-Key is required',
      })
    }

    let connection

    try {
      connection = await getTenantPool().getConnection()

      await connection.beginTransaction()

      const claim = await claimIdempotencyKey(
        connection,
        idempotencyKey,
        'receipts',
      )
      if (claim.duplicate) {
        await connection.rollback()
        return res.status(200).json({
          success: true,
          message: 'Receipt already created',
          data: { id: claim.documentId },
          duplicate: true,
          timestamp: new Date().toISOString(),
        })
      }

      // Get user full name from database
      const userFullName = await getUserFullName(created_by, connection, Master)

      // generate receipt id via the company's sequence settings
      // (defaults to the legacy CR-MMDDYY-0001 format)
      const newReceiptId = await generateDocumentId(connection, 'receipts')

      const transactionDateKey = getPeriodKeyForDate(
        String(payment_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
      )
      assertPeriodIsOpen(await findPeriodForDateKey(connection, transactionDateKey), 'create a receipt')

      const mainQuery = sql
        .insert(Accounting.receipts.tablename, {
          columns: Accounting.receipts.insertColumns,

          prefix: Accounting.receipts.prefix,

          isTransaction: true,
        })
        .build()

      const mainValues = [
        newReceiptId,
        customer_id || null,

        document_reference || null,

        payment_date || null,

        mode_of_payment || null,

        bank_name || null,

        check_number || null,

        remarks || null,

        total_amount_due || null,

        'PREPARED',

        new Date().toISOString().split('T')[0],

        userFullName || null,

        checked_by || null,

        approved_by || null,
      ]

      const [mainResult] = await connection.execute(mainQuery, mainValues)

      const receiptId = newReceiptId

      if (receipt_items && receipt_items.length > 0) {
        for (const item of receipt_items) {
          const itemQuery = sql
            .insert(Accounting.receipt_items.tablename, {
              columns: Accounting.receipt_items.insertColumns,

              prefix: Accounting.receipt_items.prefix,

              isTransaction: true,
            })
            .build()

          const itemValues = [
            receiptId,

            item.product_id || null,

            item.account_id,

            item.description,

            item.qty || null,

            item.price || 0,

            item.discount || 0,

            item.discount_type || null,

            item.vat || 0,

            item.wtax || 0,

            item.responsibility_center || '',
          ]

          await connection.execute(itemQuery, itemValues)
        }
      }

      if (journal_entries && journal_entries.length > 0) {
        for (const entry of journal_entries) {
          const entryQuery = sql
            .insert(Accounting.journal_entries.tablename, {
              columns: Accounting.journal_entries.insertColumns,

              prefix: Accounting.journal_entries.prefix,

              isTransaction: true,
            })
            .build()

          const type = entry.debit > 0 ? 'debit' : 'credit'

          const amount = entry.debit > 0 ? entry.debit : entry.credit

          const entryValues = [
            'receipts',

            receiptId,

            entry.account_id || null,

            entry.responsibility_center || '',

            type,

            amount,

            new Date().toISOString().split('T')[0],

            entry.description || '', // Added missing description field
          ]

          await connection.execute(entryQuery, entryValues)
        }
      }

      if (attachments && attachments.length > 0) {
        for (const attachment of attachments) {
          const attachmentQuery = sql
            .insert(Accounting.receipt_attachments.tablename, {
              columns: Accounting.receipt_attachments.insertColumns,

              prefix: Accounting.receipt_attachments.prefix,

              isTransaction: true,
            })
            .build()

          const attachmentValues = [
            receiptId,

            attachment.file || null,

            attachment.fileName || null,

            attachment.remarks || '',

            attachment.uploadedBy || null,

            attachment.date || new Date().toLocaleDateString(),
          ]

          await connection.execute(attachmentQuery, attachmentValues)
        }
      }

      // Allow submission without attachments - attachments are optional

      await linkIdempotencyKey(connection, idempotencyKey, 'receipts', newReceiptId)

      await connection.commit()

      const selectNewReceiptQuery = sql
        .select([
          { col: Accounting.receipts.selectOptionColumns.id, as: 'id' },
          {
            col: Accounting.receipts.selectOptionColumns.customer_id,
            as: 'customer_id',
          },
          { col: Master.customers.selectOptionColumns.name, as: 'customer' },
          {
            col: Accounting.receipts.selectOptionColumns.document_reference,
            as: 'doc_ref',
          },
          {
            col: Accounting.receipts.selectOptionColumns.collection_date,
            as: 'collection_date',
          },
          {
            col: Accounting.receipts.selectOptionColumns.mode_of_payment,
            as: 'mode',
          },
          {
            col: Accounting.receipts.selectOptionColumns.bank_name,
            as: 'bank_name',
          },
          {
            col: Accounting.receipts.selectOptionColumns.check_number,
            as: 'check_number',
          },
          { col: Accounting.receipts.selectOptionColumns.remarks, as: 'remarks' },
          {
            col: Accounting.receipts.selectOptionColumns.total_amount_due,
            as: 'amount_due',
          },
          { col: Accounting.receipts.selectOptionColumns.state, as: 'state' },
        ])
        .from(Accounting.receipts.tablename)
        .innerJoin(
          Master.customers.tablename,
          Accounting.receipts.selectOptionColumns.customer_id,
          Master.customers.selectOptionColumns.id,
        )
        .where(Accounting.receipts.selectOptionColumns.id)
        .build()

      const createdReceiptRows = await Query(
        selectNewReceiptQuery,
        [receiptId],
        [Accounting.receipts.prefix_, Master.customers.prefix_],
      )
      const createdReceipt = Array.isArray(createdReceiptRows)
        ? createdReceiptRows[0]
        : createdReceiptRows

      // Audit trail for create

      const now = new Date()

      const auditQueries = []

      auditQueries.push({
        sql: sql
          .insert(Master.audit_trail.tablename, {
            columns: Master.audit_trail.insertColumns,

            prefix: Master.audit_trail.prefix,

            isTransaction: true,
          })
          .build(),

        values: [
          receiptId || null,

          'RECEIPT',

          req.context?.username || null,

          now.toISOString().split('T')[0],

          now.toTimeString().split(' ')[0],

          `CREATE: ID ${receiptId}`,
        ],
      })

      await Transaction(auditQueries)

      notifyFromController(req, {
        type: 'DOCUMENT_CREATED',
        module: 'receipts',
        severity: 'info',
        title: `Receipt ${receiptId} created`,
        body: `Receipt ${receiptId} was created and is awaiting checking.`,
        link: '/receipts',
        entityType: 'receipt',
        entityId: receiptId,
      })

      res.status(201).json({
        success: true,

        message: 'Receipt created successfully',

        data: { id: receiptId },

        timestamp: new Date().toISOString(),
      })

      // Broadcast after response (non-blocking)
      setImmediate(() => {
        try {
          if (createdReceipt) {
            broadcastUpdates({ receipt: createdReceipt }, 'receipt_created', {
                 dbName: req.context?.dbName,
               })
          }
        } catch (err) {
          console.error('Error broadcasting receipt creation:', err)
        }
      })
    } catch (error) {
      if (connection) {
        await connection.rollback()
      }

      throw error
    } finally {
      if (connection) {
        connection.release()
      }
    }
  } catch (error) {
    console.error('Error creating receipt:', error)

    const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500

    return res.status(status).json({
      success: false,
      code: error.code || null,
      message:
        status < 500
          ? error.message
          : process.env.NODE_ENV === 'development'
            ? error.message
            : 'Server error while creating receipt',

      error:
        process.env.NODE_ENV === 'development'
          ? error.message
          : 'Internal server error',
    })
  }
}

const updateReceipt = async (req, res, next) => {
  const { receipt_id } = req.params

  const receiptId = receipt_id

  try {
    const {
      customer_id,

      document_reference,

      payment_date,

      mode_of_payment,

      bank_name,

      check_number,

      remarks,

      total_amount_due,

      created_by,

      receipt_items,

      journal_entries,

      attachments,
    } = req.body


    if (
      !customer_id ||
      !document_reference ||
      !payment_date ||
      !mode_of_payment ||
      !total_amount_due
    ) {
      return res.status(400).json({
        success: false,

        message: 'All required fields must be provided',
      })
    }

    let connection

    try {
      connection = await getTenantPool().getConnection()

      await connection.beginTransaction()

      // SAFE EDIT: an approved document keeps its journal entries immutable
      // but its remarks, attachments, and document reference can still be
      // corrected in place. This path does NOT touch items or journal rows.
      const postedSafeEdit = await assertPostedSafeEdit(
        connection,
        'receipts',
        receiptId,
        req.body,
      )

      if (postedSafeEdit) {
        await applyPostedSafeEdit(
          connection,
          'receipts',
          receiptId,
          req.body,
          postedSafeEdit,
          req.context?.username || null,
        )
        await connection.commit()

        notifyFromController(req, {
          type: 'DOCUMENT_UPDATED',
          module: 'receipts',
          severity: 'info',
          title: `Receipt ${receiptId} edited`,
          body: `Only safe fields were changed on a ${postedSafeEdit.doc.state} receipt. The journal entries were left untouched.`,
          link: '/receipts',
          entityType: 'receipt',
          entityId: receiptId,
          // changedSafe is already the list of fields that actually differ, so
          // it is the diff rather than a re-read of the submitted body.
          changes: postedSafeEdit.changedSafe,
        })

        return res.status(200).json({
          success: true,
          message: `Updated SAFE fields only (${postedSafeEdit.changedSafe.join(', ') || 'attachments'}) on ${postedSafeEdit.doc.state} Receipt ${receiptId}. Journal entries were left unchanged.`,
          data: {
            id: receiptId,
            state: postedSafeEdit.doc.state,
            safe_fields_changed: postedSafeEdit.changedSafe,
          },
          timestamp: new Date().toISOString(),
        })
      }

      // LOCK: a posted/approved document can no longer be edited.
      await assertEditableDocument(connection, 'receipts', receiptId)

      // Fetch current data for audit trail BEFORE making any updates

      const currentReceiptQuery = sql
        .select([
          {
            col: Accounting.receipts.selectOptionColumns.document_reference,
            as: 'doc_ref',
          },

          { col: Accounting.receipts.selectOptionColumns.remarks, as: 'remarks' },

          {
            col: Accounting.receipts.selectOptionColumns.customer_id,
            as: 'customer_id',
          },

          {
            col: Accounting.receipts.selectOptionColumns.collection_date,
            as: 'collection_date',
          },

          {
            col: Accounting.receipts.selectOptionColumns.mode_of_payment,
            as: 'mode_of_payment',
          },

          {
            col: Accounting.receipts.selectOptionColumns.bank_name,
            as: 'bank_name',
          },

          {
            col: Accounting.receipts.selectOptionColumns.check_number,
            as: 'check_number',
          },

          {
            col: Accounting.receipts.selectOptionColumns.total_amount_due,
            as: 'total_amount_due',
          },
        ])

        .from(Accounting.receipts.tablename)

        .where(Accounting.receipts.selectOptionColumns.id)

        .build()

      const [currentReceiptData] = await connection.execute(currentReceiptQuery, [
        receiptId,
      ])

      // Fetch current receipt items BEFORE updates

      let currentItemsData = []

      if (receipt_items && receipt_items.length > 0) {
        const currentItemsQuery = sql
          .select([
            { col: Accounting.receipt_items.selectOptionColumns.id, as: 'id' },

            {
              col: Accounting.receipt_items.selectOptionColumns.charts_of_accounts,
              as: 'account_id',
            },

            {
              col: Accounting.receipt_items.selectOptionColumns.quantity,
              as: 'quantity',
            },

            {
              col: Accounting.receipt_items.selectOptionColumns.sales_price,
              as: 'sales_price',
            },

            {
              col: Accounting.receipt_items.selectOptionColumns.description,
              as: 'description',
            },

            {
              col: Accounting.receipt_items.selectOptionColumns
                .responsibility_center,
              as: 'responsibility_center',
            },
          ])

          .from(Accounting.receipt_items.tablename)

          .where(Accounting.receipt_items.selectOptionColumns.receipts_id)

          .build()

        currentItemsData = await connection.execute(currentItemsQuery, [receiptId])
      }

      // Fetch current journal entries BEFORE updates

      let currentJournalData = []

      if (journal_entries && journal_entries.length > 0) {
        const currentJournalQuery = sql
          .select([
            { col: Accounting.journal_entries.selectOptionColumns.id, as: 'id' },

            {
              col: Accounting.journal_entries.selectOptionColumns.coa_id,
              as: 'account_id',
            },

            {
              col: Accounting.journal_entries.selectOptionColumns
                .responsibility_center,
              as: 'responsibility_center',
            },

            {
              col: Accounting.journal_entries.selectOptionColumns.amount,
              as: 'amount',
            },

            { col: Accounting.journal_entries.selectOptionColumns.type, as: 'type' },
          ])

          .from(Accounting.journal_entries.tablename)

          .where(Accounting.journal_entries.selectOptionColumns.db_name)

          .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)

          .build()

        currentJournalData = await connection.execute(currentJournalQuery, [
          'receipts',
          receiptId,
        ])
      }

      // Detect a metadata-only save. The client can re-send the same items and
      // regenerated journal entries; when they match what is stored we leave
      // the existing item/journal rows untouched so only the fields the user
      // actually edited end up in the audit trail.
      const itemsSame = await itemsEquivalentFromDb(
        connection,
        'receipts',
        receiptId,
        receipt_items,
      )

      const journalsSame = await journalsEquivalentFromDb(
        connection,
        'receipts',
        receiptId,
        journal_entries,
      )

      const documentUnchanged = itemsSame && journalsSame

      const effectiveTotalAmountDue = documentUnchanged
        ? currentReceiptData?.[0]?.total_amount_due ?? total_amount_due
        : total_amount_due

      const updateMainQuery = sql
        .update(Accounting.receipts.tablename)

        .set([
          Accounting.receipts.selectOptionColumns.customer_id,

          Accounting.receipts.selectOptionColumns.document_reference,

          Accounting.receipts.selectOptionColumns.collection_date,

          Accounting.receipts.selectOptionColumns.mode_of_payment,

          Accounting.receipts.selectOptionColumns.bank_name,

          Accounting.receipts.selectOptionColumns.check_number,

          Accounting.receipts.selectOptionColumns.remarks,

          Accounting.receipts.selectOptionColumns.total_amount_due,
        ])

        .where(Accounting.receipts.selectOptionColumns.id)

        .build()

      const updateMainValues = [
        customer_id || null,

        document_reference || null,

        payment_date || null,

        mode_of_payment || null,

        bank_name || null,

        check_number || null,

        remarks || null,

        effectiveTotalAmountDue || null,

        receiptId,
      ]

      await connection.execute(updateMainQuery, updateMainValues)

      if (receipt_items && receipt_items.length > 0) {
        if (!itemsSame) {
          const existingItemsQuery = sql
            .select([Accounting.receipt_items.selectOptionColumns.id])

          .from(Accounting.receipt_items.tablename)

          .where(Accounting.receipt_items.selectOptionColumns.receipts_id)

          .build()

        const existingItems = await Query(
          existingItemsQuery,
          [receiptId],
          [Accounting.receipt_items.prefix_],
        )

        const existingItemIds = existingItems.map((item) => item.id)

        const payloadItemIds = receipt_items
          .filter((item) => item.id)
          .map((item) => item.id)

        const itemsToDelete = existingItemIds.filter(
          (id) => !payloadItemIds.includes(id),
        )

        if (itemsToDelete.length > 0) {
          const deleteItemsQuery = sql
            .delete()

            .from(Accounting.receipt_items.tablename)

            .where(Accounting.receipt_items.selectOptionColumns.id)

            .andWhere(Accounting.receipt_items.selectOptionColumns.receipts_id)

            .build()

          for (const itemId of itemsToDelete) {
            await connection.execute(deleteItemsQuery, [itemId, receiptId])
          }
        }

        for (const item of receipt_items) {
          if (item.id) {
            const updateItemQuery = sql
              .update(Accounting.receipt_items.tablename)

              .set([
                Accounting.receipt_items.selectOptionColumns.product_service,

                Accounting.receipt_items.selectOptionColumns.charts_of_accounts,

                Accounting.receipt_items.selectOptionColumns.description,

                Accounting.receipt_items.selectOptionColumns.quantity,

                Accounting.receipt_items.selectOptionColumns.sales_price,

                Accounting.receipt_items.selectOptionColumns.discount,

                Accounting.receipt_items.selectOptionColumns.discount_type,

                Accounting.receipt_items.selectOptionColumns.vat,

                Accounting.receipt_items.selectOptionColumns.withholding_tax,

                Accounting.receipt_items.selectOptionColumns.responsibility_center,
              ])

              .where(Accounting.receipt_items.selectOptionColumns.id)

              .build()

            const updateItemValues = [
              item.product_id || null,

              item.account_id,

              item.description,

              item.qty || null,

              item.price || 0,

              item.discount || 0,

              item.discount_type || null,

              item.vat || 0,

              item.wtax || 0,

              item.responsibility_center || '',

              item.id,
            ]

            await connection.execute(updateItemQuery, updateItemValues)
          } else {
            const itemQuery = sql
              .insert(Accounting.receipt_items.tablename, {
                columns: Accounting.receipt_items.insertColumns,

                prefix: Accounting.receipt_items.prefix,

                isTransaction: true,
              })
              .build()

            const itemValues = [
              receiptId,

              item.product_id || null,

              item.account_id,

              item.description,

              item.qty || null,

              item.price || 0,

              item.discount || 0,

              item.discount_type || null,

              item.vat || 0,

              item.wtax || 0,

              item.responsibility_center || '',
            ]

            await connection.execute(itemQuery, itemValues)
          }
        }
        }
      } else {
        const deleteAllItemsQuery = sql
          .delete()

          .from(Accounting.receipt_items.tablename)

          .where(Accounting.receipt_items.selectOptionColumns.receipts_id)

          .build()

        await connection.execute(deleteAllItemsQuery, [receiptId])
      }

      if (journal_entries && journal_entries.length > 0) {
        if (!journalsSame) {
          const existingEntriesQuery = sql
          .select([Accounting.journal_entries.selectOptionColumns.id])

          .from(Accounting.journal_entries.tablename)

          .where(Accounting.journal_entries.selectOptionColumns.db_name)

          .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)

          .build()

        const existingEntries = await Query(
          existingEntriesQuery,
          ['receipts', receiptId],
          [Accounting.journal_entries.prefix_],
        )

        const existingEntryIds = existingEntries.map((entry) => entry.id)

        const payloadEntryIds = journal_entries
          .filter((entry) => entry.id)
          .map((entry) => entry.id)

        const entriesToDelete = existingEntryIds.filter(
          (id) => !payloadEntryIds.includes(id),
        )

        if (entriesToDelete.length > 0) {
          const deleteEntriesQuery = sql
            .delete()

            .from(Accounting.journal_entries.tablename)

            .where(Accounting.journal_entries.selectOptionColumns.id)

            .andWhere(Accounting.journal_entries.selectOptionColumns.db_name)

            .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)

            .build()

          for (const entryId of entriesToDelete) {
            await connection.execute(deleteEntriesQuery, [
              entryId,
              'receipts',
              receiptId,
            ])
          }
        }

        for (const entry of journal_entries) {
          const type = entry.debit > 0 ? 'debit' : 'credit'

          const amount = entry.debit > 0 ? entry.debit : entry.credit

          if (entry.id) {
            const updateEntryQuery = sql
              .update(Accounting.journal_entries.tablename)

              .set([
                Accounting.journal_entries.selectOptionColumns.coa_id,

                Accounting.journal_entries.selectOptionColumns.responsibility_center,

                Accounting.journal_entries.selectOptionColumns.type,

                Accounting.journal_entries.selectOptionColumns.amount,
              ])

              .where(Accounting.journal_entries.selectOptionColumns.id)

              .build()

            const updateEntryValues = [
              entry.account_id || null,

              entry.responsibility_center || '',

              type,

              amount,

              entry.id,
            ]

            await connection.execute(updateEntryQuery, updateEntryValues)
          } else {
            const entryQuery = sql
              .insert(Accounting.journal_entries.tablename, {
                columns: Accounting.journal_entries.insertColumns,

                prefix: Accounting.journal_entries.prefix,

                isTransaction: true,
              })
              .build()

            const entryValues = [
              'receipts',

              receiptId,

              entry.account_id || null,

              entry.responsibility_center || '',

              type,

              amount,

              new Date().toISOString().split('T')[0],

              entry.description || '', // Added missing description field
            ]

            await connection.execute(entryQuery, entryValues)
          }
        }
        }
      } else {
        const deleteAllEntriesQuery = sql
          .delete()

          .from(Accounting.journal_entries.tablename)

          .where(Accounting.journal_entries.selectOptionColumns.db_name)

          .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)

          .build()

        await connection.execute(deleteAllEntriesQuery, ['receipts', receiptId])
      }

      if (attachments && attachments.length > 0) {
        const existingAttachmentsQuery = sql
          .select([Accounting.receipt_attachments.selectOptionColumns.id])

          .from(Accounting.receipt_attachments.tablename)

          .where(Accounting.receipt_attachments.selectOptionColumns.receipt_id)

          .build()

        const existingAttachments = await Query(
          existingAttachmentsQuery,
          [receiptId],
          [Accounting.receipt_attachments.prefix_],
        )

        const existingAttachmentIds = existingAttachments.map((att) => String(att.id))

        const payloadAttachmentIds = attachments
          .filter((att) => att.id)
          .map((att) => String(att.id))

        const attachmentsToDelete = existingAttachmentIds.filter(
          (id) => !payloadAttachmentIds.includes(id),
        )

        if (attachmentsToDelete.length > 0) {
          const deleteAttachmentsQuery = sql
            .delete()

            .from(Accounting.receipt_attachments.tablename)

            .where(Accounting.receipt_attachments.selectOptionColumns.id)

            .andWhere(Accounting.receipt_attachments.selectOptionColumns.receipt_id)

            .build()

          for (const attachmentId of attachmentsToDelete) {
            await connection.execute(deleteAttachmentsQuery, [
              attachmentId,
              receiptId,
            ])
          }
        }

        for (const attachment of attachments) {
          const isExistingAttachment = existingAttachmentIds.includes(String(attachment.id))

          if (attachment.id && isExistingAttachment) {
            const updateAttachmentQuery = sql
              .update(Accounting.receipt_attachments.tablename)

              .set([
                Accounting.receipt_attachments.selectOptionColumns.file,

                Accounting.receipt_attachments.selectOptionColumns.name,

                Accounting.receipt_attachments.selectOptionColumns.remarks,

                Accounting.receipt_attachments.selectOptionColumns.uploaded_by,

                Accounting.receipt_attachments.selectOptionColumns.uploaded_date,
              ])

              .where(Accounting.receipt_attachments.selectOptionColumns.id)

              .build()

            const updateAttachmentValues = [
              attachment.file || null,

              attachment.fileName || null,

              attachment.remarks || '',

              attachment.uploadedBy || null,

              attachment.date || new Date().toLocaleDateString(),

              attachment.id,
            ]

            await connection.execute(updateAttachmentQuery, updateAttachmentValues)
          } else {
            const attachmentQuery = sql
              .insert(Accounting.receipt_attachments.tablename, {
                columns: Accounting.receipt_attachments.insertColumns,

                prefix: Accounting.receipt_attachments.prefix,

                isTransaction: true,
              })
              .build()

            const attachmentValues = [
              receiptId,

              attachment.file || null,

              attachment.fileName || null,

              attachment.remarks || '',

              attachment.uploadedBy || null,

              attachment.date || new Date().toLocaleDateString(),
            ]

            await connection.execute(attachmentQuery, attachmentValues)
          }
        }
      } else {
        // Delete all attachments if none are provided
        const deleteAllAttachmentsQuery = sql
          .delete()

          .from(Accounting.receipt_attachments.tablename)

          .where(Accounting.receipt_attachments.selectOptionColumns.receipt_id)

          .build()

        await connection.execute(deleteAllAttachmentsQuery, [receiptId])
      }

      // Track changes for audit trail using data fetched earlier
      const auditChanges = []

      // Helper function to normalize values for comparison
      const normalizeValue = (val) =>
        val === null || val === undefined ? '' : String(val).trim()
      const normalizeNumber = (val) =>
        val === null || val === undefined ? 0 : parseFloat(val)
      const normalizeDateValue = (val) => {
        if (val instanceof Date) return val.toISOString().slice(0, 10)
        const s = normalizeValue(val)
        const m = s.match(/^\d{4}-\d{2}-\d{2}/)
        return m ? m[0] : s
      }
      const normalizeIdValue = (val) => {
        const n = parseFloat(val)
        return Number.isFinite(n) ? String(n) : normalizeValue(val)
      }


      if (currentReceiptData.length > 0) {
        const current = currentReceiptData[0]

        const currentDocRef = normalizeValue(current.doc_ref)
        const newDocRef = normalizeValue(document_reference)

        if (currentDocRef !== newDocRef) {
          auditChanges.push(
            `Doc Ref: ${currentDocRef || 'NULL'} → ${newDocRef || 'NULL'}`,
          )
        }

        const currentRemarks = normalizeValue(current.remarks)
        const newRemarks = normalizeValue(remarks)

        if (currentRemarks !== newRemarks) {
          auditChanges.push(
            `Remarks: ${currentRemarks || 'NULL'} → ${newRemarks || 'NULL'}`,
          )
        }

        if (
          normalizeIdValue(current.customer_id) !==
          normalizeIdValue(customer_id)
        ) {
          auditChanges.push(`Customer ID: ${current.customer_id} → ${customer_id}`)
        }

        const currentCollectionDate = normalizeDateValue(current.collection_date)
        const newCollectionDate = normalizeDateValue(payment_date)
        if (currentCollectionDate !== newCollectionDate) {
          auditChanges.push(
            `Collection Date: ${currentCollectionDate || 'NULL'} → ${newCollectionDate || 'NULL'}`,
          )
        }

        const currentModePayment = normalizeValue(current.mode_of_payment)
        const newModePayment = normalizeValue(mode_of_payment)
        if (currentModePayment !== newModePayment) {
          auditChanges.push(
            `Mode of Payment: ${currentModePayment || 'NULL'} → ${newModePayment || 'NULL'}`,
          )
        }

        const currentBankName = normalizeValue(current.bank_name)
        const newBankName = normalizeValue(bank_name)
        if (currentBankName !== newBankName) {
          auditChanges.push(
            `Bank Name: ${currentBankName || 'NULL'} → ${newBankName || 'NULL'}`,
          )
        }

        const currentCheckNumber = normalizeValue(current.check_number)
        const newCheckNumber = normalizeValue(check_number)
        if (currentCheckNumber !== newCheckNumber) {
          auditChanges.push(
            `Check Number: ${currentCheckNumber || 'NULL'} → ${newCheckNumber || 'NULL'}`,
          )
        }

        if (!moneyEqual(current.total_amount_due, effectiveTotalAmountDue)) {
          auditChanges.push(
            `Total Amount: ${current.total_amount_due} → ${effectiveTotalAmountDue}`,
          )
        }
      }
      if (receipt_items && receipt_items.length > 0 && !itemsSame) {
        const matchedItemIds = new Set()
        const currentRows = currentItemsData[0] || []
        for (const item of receipt_items) {
          let currentItem = null

          if (item.id) {
            currentItem =
              currentRows.find(
                (row) => row.id === item.id && !matchedItemIds.has(row.id),
              ) || null
          }

          if (!currentItem) {
            const unused = currentRows.filter(
              (row) => !matchedItemIds.has(row.id),
            )
            currentItem =
              unused.find(
                (existingItem) =>
                  numericKey(existingItem.account_id) ===
                    numericKey(item.account_id) &&
                  numericKey(existingItem.quantity) === numericKey(item.qty) &&
                  moneyEqual(existingItem.sales_price, item.price ?? 0),
              ) ||
              unused.find(
                (existingItem) =>
                  numericKey(existingItem.account_id) ===
                    numericKey(item.account_id) &&
                  moneyEqual(existingItem.sales_price, item.price ?? 0),
              ) ||
              unused.find(
                (existingItem) =>
                  numericKey(existingItem.account_id) ===
                  numericKey(item.account_id),
              ) ||
              null
          }

          if (currentItem) matchedItemIds.add(currentItem.id)

          if (currentItem) {
            const currentQty = normalizeNumber(currentItem.quantity)
            const newQty = normalizeNumber(item.qty)

            if (numericKey(currentQty) !== numericKey(newQty)) {
              auditChanges.push(`Item ${currentItem.id} Qty: ${currentQty} → ${newQty}`)
            }

            const currentPrice = normalizeNumber(currentItem.sales_price)
            const newPrice = normalizeNumber(item.price)

            if (!moneyEqual(currentPrice, newPrice)) {
              auditChanges.push(
                `Item ${currentItem.id} Price: ${currentPrice} → ${newPrice}`,
              )
            }

            const currentDesc = normalizeValue(currentItem.description)
            const newDesc = normalizeValue(item.description)

            if (currentDesc !== newDesc) {
              auditChanges.push(
                `Item ${currentItem.id} Desc: ${currentDesc || 'NULL'} → ${newDesc || 'NULL'}`,
              )
            }

            const currentRespCenter = normalizeValue(
              currentItem.responsibility_center,
            )
            const newRespCenter = normalizeValue(item.responsibility_center)

            if (currentRespCenter !== newRespCenter) {
              auditChanges.push(
                `Item ${currentItem.id} Resp Center: ${currentRespCenter || 'NULL'} → ${newRespCenter || 'NULL'}`,
              )
            }
          } else {
            auditChanges.push(
              `Added new item: ${normalizeValue(item.description) || 'Unknown'}`,
            )
          }
        }
      }

      if (journal_entries && journal_entries.length > 0 && !journalsSame) {
        const matchedEntryIds = new Set()
        const currentRows = currentJournalData[0] || []
        for (const entry of journal_entries) {
          const type = entry.debit > 0 ? 'debit' : 'credit'
          const amount = entry.debit > 0 ? entry.debit : entry.credit
          let currentEntry = null

          if (entry.id) {
            currentEntry =
              currentRows.find(
                (row) => row.id === entry.id && !matchedEntryIds.has(row.id),
              ) || null
          }

          if (!currentEntry) {
            const unused = currentRows.filter(
              (row) => !matchedEntryIds.has(row.id),
            )
            const sameAccountAndType = (existingEntry) =>
              numericKey(existingEntry.account_id) ===
                numericKey(entry.account_id) &&
              String(existingEntry.type || '').toLowerCase() === type
            const sameAmountAndType = (existingEntry) =>
              moneyEqual(existingEntry.amount, amount) &&
              String(existingEntry.type || '').toLowerCase() === type

            currentEntry =
              unused.find(sameAccountAndType) ||
              unused.find(sameAmountAndType) ||
              null
          }

          if (currentEntry) matchedEntryIds.add(currentEntry.id)

          if (currentEntry) {
            const currentRespCenter = normalizeValue(
              currentEntry.responsibility_center,
            )
            const newRespCenter = normalizeValue(entry.responsibility_center)

            if (currentRespCenter !== newRespCenter) {
              auditChanges.push(
                `Journal ${currentEntry.id} Resp Center: ${currentRespCenter || 'NULL'} → ${newRespCenter || 'NULL'}`,
              )
            }

            const currentAmount = normalizeNumber(currentEntry.amount)
            const newAmount = normalizeNumber(amount)
            if (!moneyEqual(currentAmount, newAmount)) {
              auditChanges.push(
                `Journal ${currentEntry.id} Amount: ${currentAmount} → ${newAmount}`,
              )
            }

            const currentType = normalizeValue(currentEntry.type)
            if (currentType.toLowerCase() !== type.toLowerCase()) {
              auditChanges.push(
                `Journal ${currentEntry.id} Type: ${currentType} → ${type}`,
              )
            }
          } else {
            auditChanges.push(
              `Added new journal entry: ${normalizeValue(entry.responsibility_center) || 'Unassigned'}`,
            )
          }
        }
      }

      // Track attachment changes
      // Get existing attachments for comparison
      const existingAttachmentsQuery = sql
        .select([Accounting.receipt_attachments.selectOptionColumns.id])
        .from(Accounting.receipt_attachments.tablename)
        .where(Accounting.receipt_attachments.selectOptionColumns.receipt_id)
        .build()

      const existingAttachments = await Query(
        existingAttachmentsQuery,
        [receiptId],
        [Accounting.receipt_attachments.prefix_],
      )
      const existingAttachmentIds = existingAttachments.map(
        (attachment) => attachment.id,
      )

      // Fetch current attachments for comparison
      const currentAttachmentsQuery = sql
        .select([
          { col: Accounting.receipt_attachments.selectOptionColumns.id, as: 'id' },
          {
            col: Accounting.receipt_attachments.selectOptionColumns.name,
            as: 'name',
          },
          {
            col: Accounting.receipt_attachments.selectOptionColumns.remarks,
            as: 'remarks',
          },
        ])
        .from(Accounting.receipt_attachments.tablename)
        .where(Accounting.receipt_attachments.selectOptionColumns.receipt_id)
        .build()

      const currentAttachmentsData = await connection.execute(
        currentAttachmentsQuery,
        [receiptId],
      )

      if (attachments && attachments.length > 0) {
        const payloadAttachmentIds = attachments
          .filter((attachment) => attachment.id)
          .map((attachment) => attachment.id)

        // Find deleted attachments
        const deletedAttachmentIds = existingAttachmentIds.filter(
          (id) => !payloadAttachmentIds.includes(id),
        )
        if (deletedAttachmentIds.length > 0) {
          for (const deletedId of deletedAttachmentIds) {
            const deletedAttachment = currentAttachmentsData[0]?.find(
              (a) => a.id === deletedId,
            )
            if (deletedAttachment) {
              auditChanges.push(
                `Deleted attachment: ${normalizeValue(deletedAttachment.name) || 'Unknown'} (ID: ${deletedId})`,
              )
            }
          }
        }

        for (const attachment of attachments) {
          if (attachment.id) {
            const currentAttachment = currentAttachmentsData[0]?.find(
              (a) => a.id === attachment.id,
            )
            if (currentAttachment) {
              const currentRemarks = normalizeValue(currentAttachment.remarks)
              const newRemarks = normalizeValue(attachment.remarks)
              if (currentRemarks !== newRemarks) {
                auditChanges.push(
                  `Attachment ${attachment.id} Remarks: ${currentRemarks || 'NULL'} → ${newRemarks || 'NULL'}`,
                )
              }
            }
          } else {
            auditChanges.push(
              `Added new attachment: ${normalizeValue(attachment.fileName) || 'Unknown'}`,
            )
          }
        }
      } else {
        // All attachments were deleted
        if (existingAttachmentIds.length > 0) {
          for (const existingId of existingAttachmentIds) {
            const deletedAttachment = currentAttachmentsData[0]?.find(
              (a) => a.id === existingId,
            )
            if (deletedAttachment) {
              auditChanges.push(
                `Deleted attachment: ${normalizeValue(deletedAttachment.name) || 'Unknown'} (ID: ${existingId})`,
              )
            }
          }
        }
      }

      await connection.commit()

      // Create audit trail entry
      if (auditChanges.length > 0) {
        const now = new Date()
        const auditQueries = [
          {
            sql: sql
              .insert(Master.audit_trail.tablename, {
                columns: Master.audit_trail.insertColumns,
                prefix: Master.audit_trail.prefix,
                isTransaction: true,
              })
              .build(),
            values: [
              receiptId,
              'RECEIPT_UPDATE',
              req.context?.username || null,
              now.toISOString().split('T')[0],
              now.toTimeString().split(' ')[0],
              `UPDATE: ${auditChanges.join(', ')}`,
            ],
          },
        ]

        await Transaction(auditQueries)
      }

      // Fires even when auditChanges is empty: an edit that changed nothing
      // auditable still happened, and a silent notification would be worse than
      // an empty change list.
      notifyFromController(req, {
        type: 'DOCUMENT_UPDATED',
        module: 'receipts',
        severity: 'info',
        title: `Receipt ${receiptId} edited`,
        body:
          auditChanges.length > 0
            ? `${auditChanges.length} change(s) were made to this receipt.`
            : 'This receipt was edited with no tracked field changes.',
        link: '/receipts',
        entityType: 'receipt',
        entityId: receiptId,
        changes: auditChanges,
      })

      res.status(200).json({
        success: true,

        message: 'Receipt updated successfully',

        data: { id: receiptId },

        timestamp: new Date().toISOString(),
      })
    } catch (error) {
      if (connection) {
        await connection.rollback()
      }

      throw error
    } finally {
      if (connection) {
        connection.release()
      }
    }
  } catch (error) {
    if (sendJournalLockError(res, error)) {
      return
    }

    console.error('Error updating receipt:', error)

    return res.status(500).json({
      success: false,

      message: 'Server error while updating receipt',

      error:
        process.env.NODE_ENV === 'development'
          ? error.message
          : 'Internal server error',
    })
  }
}

const updateReceiptState = async (req, res, next) => {
  try {

    const { updates } = req.body


    if (!updates || !Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Updates array is required',
      })
    }

    let connection

    try {
      connection = await getTenantPool().getConnection()

      await connection.beginTransaction()

      // Get user full name from database
      const userFullName = await getUserFullName(req.context.username, connection, Master)

      const updatePromises = updates.map(async (update) => {
        const { id, currentState, changes } = update

        if (!id || !currentState) {
          throw new Error('Each update requires id and currentState')
        }

        let nextState
        let updateQuery
        let updateValues
        let auditChanges = []

        if (currentState === 'PREPARED') {
          nextState = 'CHECKED'

          updateQuery = sql
            .update(Accounting.receipts.tablename)
            .set([
              Accounting.receipts.selectOptionColumns.state,
              Accounting.receipts.selectOptionColumns.checked_by,
            ])
            .where(Accounting.receipts.selectOptionColumns.id)
            .build()

          updateValues = [nextState, userFullName, id]
        } else if (currentState === 'CHECKED') {
          nextState = 'APPROVED'

          updateQuery = sql
            .update(Accounting.receipts.tablename)
            .set([
              Accounting.receipts.selectOptionColumns.state,
              Accounting.receipts.selectOptionColumns.approved_by,
            ])
            .where(Accounting.receipts.selectOptionColumns.id)
            .build()

          updateValues = [nextState, userFullName, id]
        } else {
          throw new Error(
            `Invalid current state: ${currentState}. Only PREPARED and CHECKED can be updated.`,
          )
        }

        // Fetch current receipt data for audit trail
        const currentDataQuery = sql
          .select([
            {
              col: Accounting.receipts.selectOptionColumns.document_reference,
              as: 'doc_ref',
            },
            { col: Accounting.receipts.selectOptionColumns.remarks, as: 'remarks' },
          ])
          .from(Accounting.receipts.tablename)
          .where(Accounting.receipts.selectOptionColumns.id)
          .build()

        const [currentData] = await connection.execute(currentDataQuery, [id])

        // Fetch current receipt items
        const currentItemsQuery = sql
          .select([
            { col: Accounting.receipt_items.selectOptionColumns.id, as: 'id' },
            {
              col: Accounting.receipt_items.selectOptionColumns.quantity,
              as: 'quantity',
            },
            {
              col: Accounting.receipt_items.selectOptionColumns.sales_price,
              as: 'sales_price',
            },
          ])
          .from(Accounting.receipt_items.tablename)
          .where(Accounting.receipt_items.selectOptionColumns.receipts_id)
          .build()

        const currentItems = await connection.execute(currentItemsQuery, [id])

        // Fetch current journal entries
        const currentJournalQuery = sql
          .select([
            { col: Accounting.journal_entries.selectOptionColumns.id, as: 'id' },
            {
              col: Accounting.journal_entries.selectOptionColumns
                .responsibility_center,
              as: 'responsibility_center',
            },
          ])
          .from(Accounting.journal_entries.tablename)
          .where(Accounting.journal_entries.selectOptionColumns.db_name)
          .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)
          .build()

        const currentJournal = await connection.execute(currentJournalQuery, [
          'receipts',
          id,
        ])

        // Apply additional data changes if provided
        if (changes) {
          // Helper function to normalize values for comparison
          const normalizeValue = (val) =>
            val === null || val === undefined ? '' : String(val).trim()
          const normalizeNumber = (val) =>
            val === null || val === undefined ? 0 : parseFloat(val)

          if (changes.document_reference && currentData.length > 0) {
            const currentDocRef = normalizeValue(currentData[0].doc_ref)
            const newDocRef = normalizeValue(changes.document_reference)
            if (currentDocRef !== newDocRef) {
              auditChanges.push(
                `Doc Ref: ${currentDocRef || 'NULL'} → ${newDocRef || 'NULL'}`,
              )

              const docRefUpdateQuery = sql
                .update(Accounting.receipts.tablename)
                .set([Accounting.receipts.selectOptionColumns.document_reference])
                .where(Accounting.receipts.selectOptionColumns.id)
                .build()

              await connection.execute(docRefUpdateQuery, [
                changes.document_reference,
                id,
              ])
            }
          }

          if (changes.remarks && currentData.length > 0) {
            const currentRemarks = normalizeValue(currentData[0].remarks)
            const newRemarks = normalizeValue(changes.remarks)
            if (currentRemarks !== newRemarks) {
              auditChanges.push(
                `Remarks: ${currentRemarks || 'NULL'} → ${newRemarks || 'NULL'}`,
              )

              const remarksUpdateQuery = sql
                .update(Accounting.receipts.tablename)
                .set([Accounting.receipts.selectOptionColumns.remarks])
                .where(Accounting.receipts.selectOptionColumns.id)
                .build()

              await connection.execute(remarksUpdateQuery, [changes.remarks, id])
            }
          }

          // Track receipt items changes
          if (changes.receipt_items) {
            for (const item of changes.receipt_items) {
              if (item.id) {
                const currentItem = currentItems.find((i) => i.id === item.id)
                if (currentItem) {
                  const currentQty = normalizeNumber(currentItem.quantity)
                  const newQty = normalizeNumber(item.quantity)
                  if (currentQty !== newQty) {
                    auditChanges.push(
                      `Item ${item.id} Qty: ${currentQty} → ${newQty}`,
                    )
                  }

                  const currentPrice = normalizeNumber(currentItem.sales_price)
                  const newPrice = normalizeNumber(item.price)
                  if (currentPrice !== newPrice) {
                    auditChanges.push(
                      `Item ${item.id} Price: ${currentPrice} → ${newPrice}`,
                    )
                  }

                  const currentDesc = normalizeValue(currentItem.description)
                  const newDesc = normalizeValue(item.description)
                  if (currentDesc !== newDesc) {
                    auditChanges.push(
                      `Item ${item.id} Desc: ${currentDesc || 'NULL'} → ${newDesc || 'NULL'}`,
                    )
                  }
                }
              }
            }
          }

          // Track journal entries changes
          if (changes.journal_entries) {
            for (const entry of changes.journal_entries) {
              if (entry.id) {
                const currentEntry = currentJournal.find((j) => j.id === entry.id)
                if (currentEntry) {
                  const currentRespCenter = normalizeValue(
                    currentEntry.responsibility_center,
                  )
                  const newRespCenter = normalizeValue(entry.responsibility_center)
                  if (currentRespCenter !== newRespCenter) {
                    auditChanges.push(
                      `Journal ${entry.id} Resp Center: ${currentRespCenter || 'NULL'} → ${newRespCenter || 'NULL'}`,
                    )
                  }
                }
              }
            }
          }
        }

        await connection.execute(updateQuery, updateValues)

        return {
          id,
          nextState,
          auditChanges: auditChanges.length > 0 ? auditChanges : null,
        }
      })

      const results = await Promise.all(updatePromises)

      await connection.commit()

      // Audit trail for state update and data changes
      const now = new Date()
      const auditQueries = []

      for (const result of results) {
        let auditMessage = `STATE UPDATE: ${updates.find((u) => u.id === result.id).currentState} → ${result.nextState}`

        if (result.auditChanges) {
          auditMessage += ` | Changes: ${result.auditChanges.join(', ')}`
        }

        auditQueries.push({
          sql: sql
            .insert(Master.audit_trail.tablename, {
              columns: Master.audit_trail.insertColumns,
              prefix: Master.audit_trail.prefix,
              isTransaction: true,
            })
            .build(),
          values: [
            result.id,
            'RECEIPT_UPDATE',
            req.context?.username || null,
            now.toISOString().split('T')[0],
            now.toTimeString().split(' ')[0],
            auditMessage,
          ],
        })
      }

      if (auditQueries.length > 0) {
        await Transaction(auditQueries)
      }

      // One call can move many receipts, so this is one notification per
      // document rather than one per request - otherwise approving five receipts
      // would produce a single notification naming one of them.
      for (const result of results) {
        // Unlike the other modules, this handler's promise resolves to
        // `{ id, nextState, auditChanges }` rather than the raw mysql2 execute
        // result, so `result` carries everything the notification needs. Reading
        // from `updates` by position here would lose the audit changes, and a
        // `nextState` reference outside this loop's scope is a ReferenceError.
        const from = updates.find((u) => u.id === result.id)?.currentState ?? null
        notifyFromController(req, {
          type: 'STATUS_CHANGED',
          module: 'receipts',
          severity: 'info',
          title: `Receipt ${result.id} ${from || 'status'} → ${result.nextState}`,
          body:
            result.auditChanges && result.auditChanges.length > 0
              ? result.auditChanges.join('; ')
              : `The status moved to ${result.nextState}.`,
          link: '/receipts',
          entityType: 'receipt',
          entityId: result.id,
          changes: result.auditChanges || [
            { field: 'state', from, to: result.nextState },
          ],
        })
      }

      res.status(200).json({
        success: true,
        message: `${results.length} receipt(s) updated successfully`,
          data: {
            updatedCount: results.length,
            // This handler's promise resolves to { id, nextState, auditChanges },
            // so `result` has both. Reporting the requested state here is what the
            // client needs to move its row to the new state without a refetch.
            updates: results.map((result) => ({
              id: result.id,
              nextState: result.nextState,
            })),
          },
        timestamp: new Date().toISOString(),
      })
    } catch (error) {
      if (connection) {
        await connection.rollback()
      }

      throw error
    } finally {
      if (connection) {
        connection.release()
      }
    }
  } catch (error) {
    console.error('Error updating receipts:', error)

    return res.status(500).json({
      success: false,
      message: 'Server error while updating receipts',
      error:
        process.env.NODE_ENV === 'development'
          ? error.message
          : 'Internal server error',
    })
  }
}

const cancelReceiptState = async (req, res, next) => {
  try {
    const { updates } = req.body

    if (!updates || !Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Updates array is required',
      })
    }

    let connection

    try {
      connection = await getTenantPool().getConnection()

      await connection.beginTransaction()

      const validUpdates = updates.filter(
        (update) =>
          update &&
          update.id &&
          update.currentState !== 'CANCELLED' &&
          update.currentState !== 'REJECTED' &&
          !isPostedState(update.currentState),
      )

      const invalidUpdates = updates.filter(
        (update) =>
          !update ||
          !update.id ||
          update.currentState === 'CANCELLED' ||
          update.currentState === 'REJECTED' ||
          isPostedState(update.currentState),
      )

      if (validUpdates.length === 0) {
        return res.status(400).json({
          success: false,
          message:
            'No receipts eligible for cancellation. Only receipts not already CANCELLED, REJECTED or APPROVED/POSTED can be cancelled.',
          ignored: invalidUpdates.map((u) => ({
            id: u?.id,
            currentState: u?.currentState,
          })),
        })
      }

      const updatePromises = validUpdates.map(async (update) => {
        const { id } = update

        if (!id) {
          throw new Error('Each update requires id')
        }

        const nextState = 'CANCELLED'

        const updateQuery = sql
          .update(Accounting.receipts.tablename)
          .set([Accounting.receipts.selectOptionColumns.state])
          .where(Accounting.receipts.selectOptionColumns.id)
          .build()

        const updateValues = [nextState, id]

        return connection.execute(updateQuery, updateValues)
      })

      const results = await Promise.all(updatePromises)

      await connection.commit()

      // Audit trail for cancellation
      const now = new Date()

      const auditQueries = []

      validUpdates.forEach((u) => {
        auditQueries.push({
          sql: sql
            .insert(Master.audit_trail.tablename, {
              columns: Master.audit_trail.insertColumns,
              prefix: Master.audit_trail.prefix,
              isTransaction: true,
            })
            .build(),
          values: [
            u.id,
            'RECEIPT_STATE',
            req.context?.username || null,
            now.toISOString().split('T')[0],
            now.toTimeString().split(' ')[0],
            `STATE UPDATE:${u.currentState} → CANCELLED`,
          ],
        })
      })

await Transaction(auditQueries)

      // Only the receipts that actually moved. invalidUpdates were skipped, and a
      // notification for one would be a lie.
      for (const u of validUpdates) {
        notifyFromController(req, {
          type: 'CANCELLED',
          module: 'receipts',
          severity: 'warning',
          title: `Receipt ${u.id} cancelled`,
          body: `Receipt ${u.id} was cancelled by ${req.context?.username || 'another user'}.`,
          link: '/receipts',
          entityType: 'receipt',
          entityId: u.id,
          changes: [
            { field: 'state', from: u.currentState ?? null, to: 'CANCELLED' },
          ],
        })
      }

      res.status(200).json({
        success: true,

        message: `${validUpdates.length} receipt(s) cancelled successfully`,
        updated: validUpdates.map((u) => u.id),
        ignored: invalidUpdates.map((u) => ({
          id: u?.id,
          currentState: u?.currentState,
        })),
      })
    } catch (error) {
      if (connection) await connection.rollback()
      throw error
    } finally {
      if (connection) connection.release()
    }
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getReceipts,

  getAllReceipts,

  getReceiptAttachments,

  getPrintReceipts,

  createReceipts,

  updateReceipt,

  updateReceiptState,

  cancelReceiptState,
}
