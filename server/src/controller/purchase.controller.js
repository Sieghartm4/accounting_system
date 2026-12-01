const os = require('os')

const crypto = require('crypto')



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
  itemsEquivalentForModule,
  journalsEquivalent,
  itemsEquivalentFromDb,
  journalsEquivalentFromDb,
} = require('../util/documentDiff.util')

const {
  getIdempotencyKey,
  claimIdempotencyKey,
  linkIdempotencyKey,
} = require('../util/idempotency.util')

const {
  findPeriodForDateKey,
  assertPeriodIsOpen,
  getPeriodKeyForDate,
} = require('../util/accountingPeriod.util')

const { generateDocumentId } = require('../util/sequence.util')

const { notifyFromController } = require('../services/notification/notifyFromController')

const sql = new SQLQueryBuilder()



require('dotenv').config()



const generatePurchaseId = async (connection) =>

  // delegates to the company's sequence settings

  // (defaults to the legacy PO-MMDDYY-0001 format)

  generateDocumentId(connection, 'purchase')



const generatePurchaseItemId = (purchaseId) =>

  `${purchaseId}-ITEM-${crypto.randomUUID()}`



const resolvePaymentAccountId = async (connection, modeOfPayment, bankName) => {

  const coaQuery = sql

    .select([

      { col: Master.charts_of_accounts.selectOptionColumns.id, as: 'id' },



      { col: Master.charts_of_accounts.selectOptionColumns.name, as: 'name' },

    ])



    .from(Master.charts_of_accounts.tablename)



    .build()



  const [coaRows] = await connection.execute(coaQuery, [])



  const norm = (s) => (s || '').toLowerCase()



  let paymentAccount = null



  if (modeOfPayment === 'CASH') {

    paymentAccount =

      coaRows.find((a) => norm(a.name).includes('cash on hand')) ??

      coaRows.find((a) => norm(a.name).includes('petty cash'))

  } else if (modeOfPayment === 'CHECK' || modeOfPayment === 'BANK_TRANSFER') {

    if (bankName) {

      paymentAccount = coaRows.find((a) => norm(a.name).includes(norm(bankName)))

    }



    paymentAccount ??= coaRows.find((a) => norm(a.name).includes('cash in bank'))

  }



  return paymentAccount?.id || null

}



const resolveAccountsPayableId = async (connection) => {

  const coaQuery = sql

    .select([

      { col: Master.charts_of_accounts.selectOptionColumns.id, as: 'id' },



      { col: Master.charts_of_accounts.selectOptionColumns.name, as: 'name' },

    ])



    .from(Master.charts_of_accounts.tablename)



    .build()



  const [coaRows] = await connection.execute(coaQuery, [])



  const ap = coaRows.find((a) =>

    (a.name || '').toLowerCase().includes('accounts payable'),

  )



  return ap?.id || null

}



const regeneratePaymentsJournalEntries = async (connection, paymentIds = []) => {

  if (!paymentIds.length) return



  const apId = await resolveAccountsPayableId(connection)



  for (const paymentId of paymentIds) {

    const paymentHeaderQuery = sql

      .select([

        { col: Accounting.payments.selectOptionColumns.id, as: 'id' },



        {

          col: Accounting.payments.selectOptionColumns.mode_of_payment,

          as: 'mode_of_payment',

        },



        { col: Accounting.payments.selectOptionColumns.bank_name, as: 'bank_name' },

      ])



      .from(Accounting.payments.tablename)



      .where(Accounting.payments.selectOptionColumns.id)



      .build()



    const [headerRows] = await connection.execute(paymentHeaderQuery, [paymentId])



    const header = headerRows[0]



    if (!header) continue



    // DO NOT rewrite journal entries of an already posted/locked payment.

    // Posted journal entries are immutable.

    await assertEditableDocument(connection, 'payments', paymentId)



    const paymentAccountId = await resolvePaymentAccountId(

      connection,

      header.mode_of_payment,

      header.bank_name,

    )



    // Pull remaining payment items with responsibility center (from purchase_items)



    const itemsQuery = sql

      .select([

        { col: Accounting.payment_items.selectOptionColumns.amount_applied, as: 'amount' },



        {

          col: Accounting.purchase_items.selectOptionColumns.responsibility_center,

          as: 'responsibility_center',

        },

      ])



      .from(Accounting.payment_items.tablename)



      .innerJoin(

        Accounting.purchase_items.tablename,



        Accounting.purchase_items.selectOptionColumns.id,



        Accounting.payment_items.selectOptionColumns.purchase_id,

      )



      .where(Accounting.payment_items.selectOptionColumns.payment_id)



      .build()



    const [itemRows] = await connection.execute(itemsQuery, [paymentId])



    const totalCash = itemRows.reduce(

      (sum, r) => sum + (parseFloat(r.amount) || 0),

      0,

    )



    // Delete existing persisted payment journal entries



    const deleteJournalQuery = sql

      .delete()



      .from(Accounting.journal_entries.tablename)



      .where(Accounting.journal_entries.selectOptionColumns.db_name)



      .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)



      .build()



    await connection.execute(deleteJournalQuery, ['payments', paymentId])



    if (!apId || !paymentAccountId || totalCash <= 0) {

      continue

    }



    // Insert new payment journal entries



    const insertJournalQuery = sql

      .insert(Accounting.journal_entries.tablename, {

        columns: Accounting.journal_entries.insertColumns,



        prefix: Accounting.journal_entries.prefix,



        isTransaction: true,

      })

      .build()



    // Debit: Accounts Payable (reducing liability)



    await connection.execute(insertJournalQuery, [

      'payments',



      paymentId,



      apId,



      itemRows[0]?.responsibility_center || '',



      'debit',



      totalCash,



      new Date().toISOString().split('T')[0],

    ])



    // Credit: Cash/Bank (reducing asset)



    await connection.execute(insertJournalQuery, [

      'payments',



      paymentId,



      paymentAccountId,



      itemRows[0]?.responsibility_center || '',



      'credit',



      totalCash,



      new Date().toISOString().split('T')[0],

    ])

  }

}



const getPurchase = async (req, res, next) => {

  try {

    // pagination params

    const { offset, limit, dateFrom, dateTo, date_from, date_to } = req.query

    const purchaseDateFrom = dateFrom || date_from

    const purchaseDateTo = dateTo || date_to

    const shouldPaginate = offset !== undefined && limit !== undefined

    const offsetNum = shouldPaginate ? Math.max(0, parseInt(offset, 10) || 0) : 0

    const limitNum = shouldPaginate

      ? Math.max(1, Math.min(100, parseInt(limit, 10) || 50))

      : null



    const { status, forPayments } = req.query || {}

    const excludePaid = status === 'NOT PAID'



    const query = sql

      .select([

        { col: Accounting.purchase.selectOptionColumns.id, as: 'id' },



        { col: Accounting.purchase.selectOptionColumns.vendor_id, as: 'vendor_id' },



        { col: Master.vendors.selectOptionColumns.name, as: 'vendor' },



        {

          col: Accounting.purchase.selectOptionColumns.document_reference,

          as: 'doc_ref',

        },



        { col: Accounting.purchase.selectOptionColumns.terms, as: 'terms' },



        {

          col: Accounting.purchase.selectOptionColumns.date_delivered,

          as: 'date_delivered',

        },



        { col: Accounting.purchase.selectOptionColumns.date_due, as: 'date_due' },



        { col: Accounting.purchase.selectOptionColumns.remarks, as: 'remarks' },



        {

          col: Accounting.purchase.selectOptionColumns.total_amount_due,

          as: 'amount_due',

        },



        {

          col: Accounting.purchase.selectOptionColumns.paid_amount,

          as: 'paid_amount',

        },

        // Include pending payments (not yet approved)
        {
          col: `COALESCE((
            SELECT SUM(pi.${Accounting.payment_items.selectOptionColumns.amount_applied})
            FROM ${Accounting.payment_items.tablename} pi
            INNER JOIN ${Accounting.payments.tablename} p ON p.${Accounting.payments.selectOptionColumns.id} = pi.${Accounting.payment_items.selectOptionColumns.payment_id}
            WHERE pi.${Accounting.payment_items.selectOptionColumns.purchase_id} = ${Accounting.purchase.selectOptionColumns.id}
            AND p.${Accounting.payments.selectOptionColumns.state} != 'APPROVED'
          ), 0)`,
          as: 'pending_payments',
        },

        { col: Accounting.purchase.selectOptionColumns.status, as: 'status' },



        { col: Accounting.purchase.selectOptionColumns.state, as: 'state' },

      ])



      .from(Accounting.purchase.tablename)



      .innerJoin(

        Master.vendors.tablename,

        Accounting.purchase.selectOptionColumns.vendor_id,

        Master.vendors.selectOptionColumns.id,

      )



      .build()



    const purchaseDateColumn = `DATE(${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.date_delivered})`

    let whereClause = ''

    const queryParams = []



    // Only apply payments filter when requested by payments page

    if (forPayments) {

      // Filter out purchases where payments sum equals or exceeds amount due (regardless of payment state)

      const paymentsSubquery =

        `SELECT COALESCE(SUM(pi.${Accounting.payment_items.selectOptionColumns.amount_applied}), 0) as total_paid ` +

        `FROM ${Accounting.payment_items.tablename} pi ` +

        `WHERE pi.${Accounting.payment_items.selectOptionColumns.purchase_id} = ${Accounting.purchase.selectOptionColumns.id}`



      whereClause += ` WHERE (${Accounting.purchase.selectOptionColumns.total_amount_due} - COALESCE((${paymentsSubquery}), 0)) > 0`

      whereClause += ` AND ${Accounting.purchase.selectOptionColumns.state} = 'APPROVED'`

    }



    // Filter out purchases that already have payments when status is 'NOT PAID'

    if (excludePaid) {

      whereClause += ` WHERE NOT EXISTS (SELECT 1 FROM ${Accounting.payment_items.tablename} pi INNER JOIN ${Accounting.purchase_items.tablename} pi_items ON pi_items.${Accounting.purchase_items.selectOptionColumns.id} = pi.${Accounting.payment_items.selectOptionColumns.purchase_id} WHERE pi_items.${Accounting.purchase_items.selectOptionColumns.purchase_id} = ${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.id})`

    }



    if (purchaseDateFrom) {

      if (whereClause) {

        whereClause += ` AND ${purchaseDateColumn} >= ?`

      } else {

        whereClause += ` WHERE ${purchaseDateColumn} >= ?`

      }

      queryParams.push(purchaseDateFrom)

    }



    if (purchaseDateTo) {

      if (whereClause) {

        whereClause += ` AND ${purchaseDateColumn} <= ?`

      } else {

        whereClause += ` WHERE ${purchaseDateColumn} <= ?`

      }

      queryParams.push(purchaseDateTo)

    }



    const queryWithWhere = query + whereClause

    if (shouldPaginate) {

      queryParams.push(limitNum)

      queryParams.push(offsetNum)

    }



    const paginatedQuery = shouldPaginate

      ? `${queryWithWhere} ORDER BY ${Accounting.purchase.selectOptionColumns.id} DESC LIMIT ? OFFSET ?`

      : `${queryWithWhere} ORDER BY ${Accounting.purchase.selectOptionColumns.id} DESC`



    let purchases = await Query(paginatedQuery, queryParams, [

      Accounting.purchase.prefix_,

      Master.vendors.prefix_,

    ])



    res.status(200).json({

      success: true,



      message: 'Purchases retrieved successfully',



      data: purchases,



      count: purchases.length,



      offset: offsetNum,



      limit: limitNum,



      hasMore: shouldPaginate ? purchases.length === limitNum : false,



      timestamp: new Date().toISOString(),

    })

  } catch (error) {

    console.error('Error fetching purchases:', error)



    return res.status(500).json({

      success: false,



      message: 'Server error while fetching purchases',



      error:

        process.env.NODE_ENV === 'development'

          ? error.message

          : 'Internal server error',

    })

  }

}



const getAllPurchase = async (req, res, next) => {

  const { id } = req.params



  const purchaseId = String(id)



  try {

    const purchase_query = sql

      .select([

        { col: Accounting.purchase.selectOptionColumns.id, as: 'id' },



        { col: Accounting.purchase.selectOptionColumns.vendor_id, as: 'vendor_id' },



        { col: Master.vendors.selectOptionColumns.name, as: 'vendor' },



        {

          col: Accounting.purchase.selectOptionColumns.document_reference,

          as: 'doc_ref',

        },



        { col: Accounting.purchase.selectOptionColumns.terms, as: 'terms' },



        {

          col: Accounting.purchase.selectOptionColumns.date_delivered,

          as: 'date_delivered',

        },



        { col: Accounting.purchase.selectOptionColumns.date_due, as: 'date_due' },



        { col: Accounting.purchase.selectOptionColumns.remarks, as: 'remarks' },



        {

          col: Accounting.purchase.selectOptionColumns.total_amount_due,

          as: 'amount_due',

        },



        { col: Accounting.purchase.selectOptionColumns.status, as: 'status' },



        { col: Accounting.purchase.selectOptionColumns.state, as: 'state' },

      ])



      .from(Accounting.purchase.tablename)



      .innerJoin(

        Master.vendors.tablename,

        Accounting.purchase.selectOptionColumns.vendor_id,

        Master.vendors.selectOptionColumns.id,

      )



      .where(Accounting.purchase.selectOptionColumns.id)



      .build()



    let purchases = await Query(

      purchase_query,

      [purchaseId],

      [

        Accounting.purchase.prefix_,

        Master.vendors.prefix_,

        Master.vendors_information.prefix_,

      ],

    )



    purchases = (purchases || []).map((r) => ({

      ...r,

      vendor_address: r.vendor_address || '',

      vendor_tin: r.vendor_tin || '',

    }))



    const purchase_items_query = sql

      .select([

        { col: Accounting.purchase_items.selectOptionColumns.id, as: 'id' },



        {

          col: Accounting.purchase_items.selectOptionColumns.product_service,

          as: 'product_service_id',

        },



        {

          col: Master.products_service.selectOptionColumns.name,

          as: 'product_service_name',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.charts_of_accounts,

          as: 'charts_of_accounts_id',

        },



        {

          col: Master.charts_of_accounts.selectOptionColumns.name,

          as: 'charts_of_accounts_name',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.description,

          as: 'description',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.quantity,

          as: 'quantity',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.purchase_price,

          as: 'purchase_price',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.discount,

          as: 'discount',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.discount_type,

          as: 'discount_type',

        },



        { col: Accounting.purchase_items.selectOptionColumns.vat, as: 'vat_id' },



        { col: Master.vat.selectOptionColumns.code, as: 'vat_code' },



        { col: Master.vat.selectOptionColumns.name, as: 'vat_name' },



        { col: Master.vat.selectOptionColumns.rate, as: 'vat_rate' },



        {

          col: Accounting.purchase_items.selectOptionColumns.withholding_tax,

          as: 'witholding_tax_id',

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

          col: Accounting.purchase_items.selectOptionColumns.responsibility_center,

          as: 'responsibility_center',

        },

      ])



      .from(Accounting.purchase_items.tablename)



      .leftJoin(

        Master.withholding_tax.tablename,

        Accounting.purchase_items.selectOptionColumns.withholding_tax,

        Master.withholding_tax.selectOptionColumns.id,

      )



      .leftJoin(

        Master.vat.tablename,

        Accounting.purchase_items.selectOptionColumns.vat,

        Master.vat.selectOptionColumns.id,

      )



      .leftJoin(

        Master.products_service.tablename,

        Accounting.purchase_items.selectOptionColumns.product_service,

        Master.products_service.selectOptionColumns.id,

      )



      .innerJoin(

        Master.charts_of_accounts.tablename,

        Accounting.purchase_items.selectOptionColumns.charts_of_accounts,

        Master.charts_of_accounts.selectOptionColumns.id,

      )



      .where(Accounting.purchase_items.selectOptionColumns.purchase_id)



      .build()



    let purchase_items = await Query(

      purchase_items_query,

      [purchaseId],

      [Accounting.purchase_items.prefix_],

    )



    // Convert decimal VAT/WHT IDs to integers for frontend compatibility



    purchase_items = purchase_items.map((item) => ({

      ...item,



      vat_id: parseInt(item.vat_id) || 0,



      witholding_tax_id: parseInt(item.witholding_tax_id) || 0,

    }))



    const purchase_journal_query = sql

      .select([

        { col: Accounting.journal_entries.selectOptionColumns.id, as: 'id' },



        {

          col: Accounting.journal_entries.selectOptionColumns.coa_id,

          as: 'charts_of_accounts_id',

        },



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



    let purchase_journal = await Query(

      purchase_journal_query,

      ['purchase', purchaseId],

      [Accounting.journal_entries.prefix_],

    )



    const purchase_attachments_query = sql

      .select([

        { col: Accounting.purchase_attachments.selectOptionColumns.id, as: 'id' },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.name,

          as: 'name',

        },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.remarks,

          as: 'remarks',

        },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.uploaded_by,

          as: 'uploaded_by',

        },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.uploaded_date,

          as: 'uploaded_date',

        },

      ])



      .from(Accounting.purchase_attachments.tablename)



      .where(Accounting.purchase_attachments.selectOptionColumns.purchase_id)



      .build()



    let purchase_attachments = await Query(

      purchase_attachments_query,

      [purchaseId],

      [Accounting.purchase_attachments.prefix_],

    )




    res.status(200).json({

      success: true,



      message: 'Purchase retrieved successfully',



      data: purchases,



      items: purchase_items,



      journal: purchase_journal,



      attachments: purchase_attachments,



      count: purchases.length,



      timestamp: new Date().toISOString(),

    })

  } catch (error) {

    console.error('Error fetching purchase:', error)



    return res.status(500).json({

      success: false,



      message: 'Server error while fetching purchase',



      error:

        process.env.NODE_ENV === 'development'

          ? error.message

          : 'Internal server error',

    })

  }

}



const getPurchaseAttachments = async (req, res, next) => {
  const { purchase_id } = req.params

  try {
    const purchase_attachments_query = sql

      .select([

        { col: Accounting.purchase_attachments.selectOptionColumns.id, as: 'id' },

        {

          col: Accounting.purchase_attachments.selectOptionColumns.file,

          as: 'file',

        },

        {

          col: Accounting.purchase_attachments.selectOptionColumns.name,

          as: 'name',

        },

        {

          col: Accounting.purchase_attachments.selectOptionColumns.remarks,

          as: 'remarks',

        },

        {

          col: Accounting.purchase_attachments.selectOptionColumns.uploaded_by,

          as: 'uploaded_by',

        },

        {

          col: Accounting.purchase_attachments.selectOptionColumns.uploaded_date,

          as: 'uploaded_date',

        },
      ])



      .from(Accounting.purchase_attachments.tablename)



      .where(Accounting.purchase_attachments.selectOptionColumns.purchase_id)



      .build()



    let purchase_attachments = await Query(

      purchase_attachments_query,

      [purchase_id],

      [Accounting.purchase_attachments.prefix_],

    )



    res.status(200).json({

      success: true,



      message: 'Purchase attachments retrieved successfully',



      data: purchase_attachments,



      count: purchase_attachments.length,



      timestamp: new Date().toISOString(),

    })

  } catch (error) {

    console.error('Error fetching purchase attachments:', error)



    return res.status(500).json({

      success: false,



      message: 'Server error while fetching purchase attachments',



      error:

        process.env.NODE_ENV === 'development'

          ? error.message

          : 'Internal server error',

    })

  }

}



const createPurchase = async (req, res, next) => {

  try {

    const {

      vendor_id,



      document_reference,



      terms,



      date_delivered,



      date_due,



      remarks,



      total_amount_due,



      created_by,



      checked_by,



      approved_by,



      purchase_items,



      journal_entries,



      attachments,

    } = req.body




    if (

      !vendor_id ||

      !terms ||

      !date_delivered ||

      !date_due ||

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
        'purchase',
      )

      if (claim.duplicate) {

        await connection.rollback()

        return res.status(200).json({

          success: true,

          message: 'Purchase already created',

          data: { id: claim.documentId },

          duplicate: true,

          timestamp: new Date().toISOString(),

        })

      }



      // Get user full name from database

      const userFullName = await getUserFullName(created_by, connection, Master)



      const purchaseId = await generatePurchaseId(connection)



      const transactionDateKey = getPeriodKeyForDate(
        String(date_delivered || date_due || new Date().toISOString().slice(0, 10)).slice(0, 10),
      )
      assertPeriodIsOpen(await findPeriodForDateKey(connection, transactionDateKey), 'create a purchase')



      const mainQuery = sql

        .insert(Accounting.purchase.tablename, {

          columns: Accounting.purchase.insertColumns,



          prefix: Accounting.purchase.prefix,



          isTransaction: true,

        })

        .build()



      const mainValues = [

        purchaseId,

        vendor_id || null,



        document_reference || ' ',



        terms || null,



        date_delivered || null,



        date_due || null,



        remarks || null,



        total_amount_due || null,



        0, // paid_amount - default to 0 for new purchases



        'UNPAID',



        'PREPARED',



        new Date().toISOString().split('T')[0],



        userFullName || null,



        checked_by || null,



        approved_by || null,

      ]



      await connection.execute(mainQuery, mainValues)



      if (purchase_items && purchase_items.length > 0) {

        for (const item of purchase_items) {

          const itemId = generatePurchaseItemId(purchaseId)

          const itemQuery = sql

            .insert(Accounting.purchase_items.tablename, {

              columns: Accounting.purchase_items.insertColumns,



              prefix: Accounting.purchase_items.prefix,



              isTransaction: true,

            })

            .build()



          const itemValues = [

            itemId,



            purchaseId,



            item.product_service || null,



            item.charts_of_accounts || null,



            item.description || null,



            item.quantity || 0,



            item.purchase_price || 0,



            item.discount || 0,



            item.discount_type || null,



            item.vat || 0,



            item.witholding_tax || 0,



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

            'purchase',



            purchaseId,



            entry.charts_of_accounts || null,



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

          // Skip attachments with no file data (empty rows)

          if (!attachment.file && !attachment.name) {

            continue

          }




          const attachmentQuery = sql

            .insert(Accounting.purchase_attachments.tablename, {

              columns: Accounting.purchase_attachments.insertColumns,



              prefix: Accounting.purchase_attachments.prefix,



              isTransaction: true,

            })

            .build()



          const attachmentValues = [

            purchaseId,



            attachment.file || null,



            attachment.name || null,



            attachment.remarks || '',



            attachment.uploaded_by || null,



            attachment.uploaded_date || new Date().toISOString().split('T')[0],

          ]



          await connection.execute(attachmentQuery, attachmentValues)

        }

      }



      await linkIdempotencyKey(
        connection,
        idempotencyKey,
        'purchase',
        purchaseId,
      )

      await connection.commit()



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

          purchaseId || null,



          'PURCHASE',



          req.context?.username || null,



          now.toISOString().split('T')[0],



          now.toTimeString().split(' ')[0],



          `CREATE: ID ${purchaseId}`,

        ],

      })



      await Transaction(auditQueries)

      notifyFromController(req, {
        type: 'DOCUMENT_CREATED',
        module: 'purchase',
        severity: 'info',
        title: `Purchase ${purchaseId} created`,
        body: `Purchase ${purchaseId} was created and is awaiting checking.`,
        link: '/purchase',
        entityType: 'purchase',
        entityId: purchaseId,
      })

      res.status(201).json({

        success: true,



        message: 'Purchase created successfully',



        data: { id: purchaseId },



        timestamp: new Date().toISOString(),

      })



      // Broadcast after response (non-blocking)

      setImmediate(async () => {

        try {

          const selectNewPurchaseQuery = sql

            .select([

              { col: Accounting.purchase.selectOptionColumns.id, as: 'id' },

              { col: Master.vendors.selectOptionColumns.name, as: 'vendor' },

              {

                col: Accounting.purchase.selectOptionColumns.document_reference,

                as: 'doc_ref',

              },

              { col: Accounting.purchase.selectOptionColumns.terms, as: 'terms' },

              {

                col: Accounting.purchase.selectOptionColumns.date_delivered,

                as: 'date_delivered',

              },

              {

                col: Accounting.purchase.selectOptionColumns.date_due,

                as: 'date_due',

              },

              {

                col: Accounting.purchase.selectOptionColumns.remarks,

                as: 'remarks',

              },

              {

                col: Accounting.purchase.selectOptionColumns.total_amount_due,

                as: 'amount_due',

              },

              { col: Accounting.purchase.selectOptionColumns.status, as: 'status' },

              { col: Accounting.purchase.selectOptionColumns.state, as: 'state' },

            ])

            .from(Accounting.purchase.tablename)

            .innerJoin(

              Master.vendors.tablename,

              Accounting.purchase.selectOptionColumns.vendor_id,

              Master.vendors.selectOptionColumns.id,

            )

            .where(Accounting.purchase.selectOptionColumns.id)

            .build()



          const createdPurchaseRows = await Query(

            selectNewPurchaseQuery,

            [purchaseId],

            [Accounting.purchase.prefix_, Master.vendors.prefix_],

          )

          const createdPurchase = Array.isArray(createdPurchaseRows)

            ? createdPurchaseRows[0]

            : createdPurchaseRows



          if (createdPurchase) {

            broadcastUpdates({ purchase: createdPurchase }, 'purchase_created', {
                 dbName: req.context?.dbName,
               })

          }

        } catch (err) {

          console.error('Error broadcasting purchase creation:', err)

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

    console.error('Error creating purchase:', error)



    const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500

    return res.status(status).json({

      success: false,

      code: error.code || null,

      message:
        status < 500
          ? error.message
          : process.env.NODE_ENV === 'development'
            ? error.message
            : 'Server error while creating purchase',

      error:

        process.env.NODE_ENV === 'development'

          ? error.message

          : 'Internal server error',

    })

  }

}



const updatePurchaseState = async (req, res, next) => {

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

      const userFullName = await getUserFullName(

        req.context.username,

        connection,

        Master,

      )



      const updatePromises = updates.map(async (update) => {

        const { id, currentState } = update



        const purchaseId = String(id || '').trim()



        if (!purchaseId || !currentState) {

          throw new Error('Each update requires valid id and currentState')

        }



        let nextState

        let updateQuery

        let updateValues



        if (currentState === 'PREPARED') {

          nextState = 'CHECKED'



          updateQuery = sql

            .update(Accounting.purchase.tablename)

            .set([

              Accounting.purchase.selectOptionColumns.state,

              Accounting.purchase.selectOptionColumns.checked_by,

            ])

            .where(Accounting.purchase.selectOptionColumns.id)

            .build()



          updateValues = [nextState, userFullName, purchaseId]

        } else if (currentState === 'CHECKED') {

          nextState = 'APPROVED'



          updateQuery = sql

            .update(Accounting.purchase.tablename)

            .set([

              Accounting.purchase.selectOptionColumns.state,

              Accounting.purchase.selectOptionColumns.approved_by,

            ])

            .where(Accounting.purchase.selectOptionColumns.id)

            .build()



          updateValues = [nextState, userFullName, purchaseId]

        } else {

          throw new Error(

            `Invalid current state: ${currentState}. Only PREPARED and CHECKED can be updated.`,

          )

        }



        return connection.execute(updateQuery, updateValues)

      })



      const results = await Promise.all(updatePromises)



      await connection.commit()



      // Audit trail for state update



      const now = new Date()



      const auditQueries = []



      updates.forEach((u) => {

        const nextState = u.currentState === 'PREPARED' ? 'CHECKED' : 'APPROVED'



        auditQueries.push({

          sql: sql

            .insert(Master.audit_trail.tablename, {

              columns: Master.audit_trail.insertColumns,



              prefix: Master.audit_trail.prefix,



              isTransaction: true,

            })

            .build(),



          values: [

            u.id, // FIXED: replace null with purchase ID



            'PURCHASE_STATE',



            req.context?.username || null,



            now.toISOString().split('T')[0],



            now.toTimeString().split(' ')[0],



            `STATE UPDATE: ${u.currentState} → ${nextState}`,

          ],

        })

      })



      await Transaction(auditQueries)

      for (let index = 0; index < results.length; index++) {
        // `results` are raw mysql2 execute results, so they carry no `id`;
        // `updates.find(u => u.id === result.id)` therefore matched nothing, the title
        // rendered the literal word "undefined" and entity_id was written null. The
        // row each result belongs to comes from `updates` by position instead -
        // updatePromises is built by mapping over `updates`, so the orders match.
        const requested = updates[index]
        const from = requested?.currentState ?? null
        const nextState = from === 'PREPARED' ? 'CHECKED' : 'APPROVED'
        notifyFromController(req, {
          type: 'STATUS_CHANGED',
          module: 'purchase',
          severity: 'info',
          title: `Purchase ${requested?.id} ${from || 'status'} → ${nextState}`,
          body: `The status moved to ${nextState}.`,
          link: '/purchase',
          entityType: 'purchase',
          entityId: requested?.id,
          changes: [{ field: 'state', from, to: nextState }],
        })
      }

      res.status(200).json({

        success: true,



        message: `${results.length} purchase(s) updated successfully`,



        data: {

          updatedCount: results.length,



          updates: updates.map((update) => ({ id: update.id })),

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

    console.error('Error updating purchase:', error)



    return res.status(500).json({

      success: false,



      message: 'Server error while updating purchase',



      error:

        process.env.NODE_ENV === 'development'

          ? error.message

          : 'Internal server error',

    })

  }

}



const cancelPurchaseState = async (req, res, next) => {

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

            'No purchases eligible for cancellation. Only purchases not already CANCELLED, REJECTED or APPROVED/POSTED can be cancelled.',

          ignored: invalidUpdates.map((u) => ({

            id: u?.id,

            currentState: u?.currentState,

          })),

        })

      }



      const updatePromises = validUpdates.map(async (update) => {

        const { id } = update



        const purchaseId = String(id || '').trim()



        if (!purchaseId) {

          throw new Error('Each update requires valid id')

        }



        const nextState = 'CANCELLED'



        const updateQuery = sql

          .update(Accounting.purchase.tablename)

          .set([Accounting.purchase.selectOptionColumns.state])

          .where(Accounting.purchase.selectOptionColumns.id)

          .build()



        const updateValues = [nextState, purchaseId]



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

            'PURCHASE_STATE',

            req.context?.username || null,

            now.toISOString().split('T')[0],

            now.toTimeString().split(' ')[0],

            `STATE UPDATE:${u.currentState} → CANCELLED`,

          ],

        })

      })



      await Transaction(auditQueries)

      for (const u of validUpdates) {
        notifyFromController(req, {
          type: 'CANCELLED',
          module: 'purchase',
          severity: 'warning',
          title: `Purchase ${u.id} cancelled`,
          body: `Purchase ${u.id} was cancelled.`,
          link: '/purchase',
          entityType: 'purchase',
          entityId: u.id,
          changes: [{ field: 'state', from: u.currentState, to: 'CANCELLED' }],
        })
      }

      res.status(200).json({

        success: true,

        message: `${validUpdates.length} purchase(s) cancelled successfully`,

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



const updatePurchase = async (req, res, next) => {

  const { purchase_id } = req.params



  const purchaseId = String(purchase_id)



  try {

    const {

      vendor_id,



      document_reference,



      terms,



      date_delivered,



      date_due,



      remarks,



      total_amount_due,



      created_by,



      purchase_items,



      journal_entries,



      attachments,

    } = req.body



    if (

      !vendor_id ||

      !document_reference ||

      !terms ||

      !date_delivered ||

      !date_due ||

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
        'purchase',
        purchaseId,
        req.body,
      )

      if (postedSafeEdit) {
        await applyPostedSafeEdit(
          connection,
          'purchase',
          purchaseId,
          req.body,
          postedSafeEdit,
          req.context?.username || null,
        )
        await connection.commit()
        return res.status(200).json({
          success: true,
          message: `Updated SAFE fields only (${postedSafeEdit.changedSafe.join(', ') || 'attachments'}) on ${postedSafeEdit.doc.state} Purchase ${purchaseId}. Journal entries were left unchanged.`,
          data: {
            id: purchaseId,
            state: postedSafeEdit.doc.state,
            safe_fields_changed: postedSafeEdit.changedSafe,
          },
          timestamp: new Date().toISOString(),
        })
      }

      // LOCK: a posted/approved document can no longer be edited. This blocks

      // any path that deletes + regenerates its journal entries.

      await assertEditableDocument(connection, 'purchase', purchaseId)



      // Fetch current data for audit trail BEFORE making any updates

      const currentPurchaseQuery = sql

        .select([

          {

            col: Accounting.purchase.selectOptionColumns.vendor_id,

            as: 'vendor_id',

          },

          {

            col: Accounting.purchase.selectOptionColumns.document_reference,

            as: 'document_reference',

          },

          { col: Accounting.purchase.selectOptionColumns.terms, as: 'terms' },

          {

            col: Accounting.purchase.selectOptionColumns.date_delivered,

            as: 'date_delivered',

          },

          { col: Accounting.purchase.selectOptionColumns.date_due, as: 'date_due' },

          { col: Accounting.purchase.selectOptionColumns.remarks, as: 'remarks' },

          {

            col: Accounting.purchase.selectOptionColumns.total_amount_due,

            as: 'total_amount_due',

          },

        ])

        .from(Accounting.purchase.tablename)

        .where(Accounting.purchase.selectOptionColumns.id)

        .build()



      const [currentPurchaseData] = await connection.execute(currentPurchaseQuery, [

        purchaseId,

      ])



      // Fetch current purchase items BEFORE updates

      let currentItemsData = []

      if (purchase_items && purchase_items.length > 0) {

        const currentItemsQuery = sql

          .select([

            { col: Accounting.purchase_items.selectOptionColumns.id, as: 'id' },

            {

              col: Accounting.purchase_items.selectOptionColumns.charts_of_accounts,

              as: 'account_id',

            },

            {

              col: Accounting.purchase_items.selectOptionColumns.quantity,

              as: 'quantity',

            },

            {

              col: Accounting.purchase_items.selectOptionColumns.purchase_price,

              as: 'purchase_price',

            },

            {

              col: Accounting.purchase_items.selectOptionColumns.description,

              as: 'description',

            },

            {

              col: Accounting.purchase_items.selectOptionColumns

                .responsibility_center,

              as: 'responsibility_center',

            },

          ])

          .from(Accounting.purchase_items.tablename)

          .where(Accounting.purchase_items.selectOptionColumns.purchase_id)

          .build()



        currentItemsData = await connection.execute(currentItemsQuery, [purchaseId])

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

          'purchase',

          purchaseId,

        ])

      }



      // Detect a metadata-only save. The client can re-send the same items and
      // regenerated journal entries; when they match what is stored we leave
      // the existing item/journal rows untouched so only the fields the user
      // actually edited end up in the audit trail.
      const itemsSame = await itemsEquivalentFromDb(
        connection,
        'purchase',
        purchaseId,
        Array.isArray(purchase_items)
          ? purchase_items.map((item) => ({
              product_id: item.product_service ?? item.product_id,
              account_id: item.charts_of_accounts ?? item.account_id,
              description: item.description,
              qty: item.quantity ?? item.qty,
              price: item.purchase_price ?? item.price,
              discount: item.discount,
              discount_type: item.discount_type,
              vat: item.vat,
              wtax: item.witholding_tax ?? item.withholding_tax ?? item.wtax,
              responsibility_center: item.responsibility_center,
            }))
          : purchase_items,
      )

      // The purchase form submits journal entries with `charts_of_accounts`
      // (DB column name) instead of `account_id`; normalize so equivalence
      // checks and audit matching see a consistent shape.
      const normalizedJournalEntries = Array.isArray(journal_entries)
        ? journal_entries.map((entry) => ({
            ...entry,
            account_id: entry.account_id ?? entry.charts_of_accounts,
          }))
        : journal_entries

      const journalsSame = await journalsEquivalentFromDb(
        connection,
        'purchase',
        purchaseId,
        normalizedJournalEntries,
      )

      const documentUnchanged = itemsSame && journalsSame

      const effectiveTotalAmountDue = documentUnchanged
        ? currentPurchaseData[0]?.total_amount_due ?? total_amount_due
        : total_amount_due



      // Fetch current attachments BEFORE updates

      let currentAttachmentsData = []

      const currentAttachmentsQuery = sql

        .select([

          { col: Accounting.purchase_attachments.selectOptionColumns.id, as: 'id' },

          {

            col: Accounting.purchase_attachments.selectOptionColumns.name,

            as: 'name',

          },

          {

            col: Accounting.purchase_attachments.selectOptionColumns.remarks,

            as: 'remarks',

          },

        ])

        .from(Accounting.purchase_attachments.tablename)

        .where(Accounting.purchase_attachments.selectOptionColumns.purchase_id)

        .build()



      currentAttachmentsData = await connection.execute(currentAttachmentsQuery, [

        purchaseId,

      ])



      const updateMainQuery = sql

        .update(Accounting.purchase.tablename)



        .set([

          Accounting.purchase.selectOptionColumns.vendor_id,



          Accounting.purchase.selectOptionColumns.document_reference,



          Accounting.purchase.selectOptionColumns.terms,



          Accounting.purchase.selectOptionColumns.date_delivered,



          Accounting.purchase.selectOptionColumns.date_due,



          Accounting.purchase.selectOptionColumns.remarks,



          Accounting.purchase.selectOptionColumns.total_amount_due,

        ])



        .where(Accounting.purchase.selectOptionColumns.id)



        .build()



      const updateMainValues = [

        vendor_id || null,



        document_reference || null,



        terms || null,



        date_delivered || null,



        date_due || null,



        remarks || null,



        effectiveTotalAmountDue || null,



        purchaseId,

      ]



      await connection.execute(updateMainQuery, updateMainValues)



      if (purchase_items && purchase_items.length > 0 && !itemsSame) {

        const existingItemsQuery = sql

          .select([Accounting.purchase_items.selectOptionColumns.id])



          .from(Accounting.purchase_items.tablename)



          .where(Accounting.purchase_items.selectOptionColumns.purchase_id)



          .build()



        const existingItems = await Query(

          existingItemsQuery,

          [purchaseId],

          [Accounting.purchase_items.prefix_],

        )



        const existingItemIds = existingItems.map((item) => item.id)



        // Only process item deletions if purchase_items array exists and has items with IDs



        let itemsToDelete = []



        if (purchase_items && purchase_items.length > 0) {

          const payloadItemIds = purchase_items

            .filter((item) => item.id)

            .map((item) => item.id)



          itemsToDelete = existingItemIds.filter(

            (id) => !payloadItemIds.includes(id),

          )

        }



        if (itemsToDelete.length > 0) {

          // Delete payment references first (cascade) so purchase items can be removed



          const affectedPaymentsQuery = sql

            .select([

              {

                col: Accounting.payment_items.selectOptionColumns.payment_id,

                as: 'payment_id',

              },

            ])



            .from(Accounting.payment_items.tablename)



            .whereIn(

              Accounting.payment_items.selectOptionColumns.purchase_id,

              itemsToDelete,

            )



            .build()



          const affectedPayments = await Query(

            affectedPaymentsQuery,



            itemsToDelete,



            [Accounting.payment_items.prefix_],

          )



          const affectedPaymentIds = [

            ...new Set(affectedPayments.map((r) => r.payment_id)),

          ]



          if (affectedPaymentIds.length > 0) {

            const placeholders = affectedPaymentIds.map(() => '?').join(',')



            const deletePaymentJournalSql = `DELETE FROM ${Accounting.journal_entries.tablename} WHERE ${Accounting.journal_entries.selectOptionColumns.db_name} = ? AND ${Accounting.journal_entries.selectOptionColumns.db_id} IN (${placeholders})`



            await connection.execute(deletePaymentJournalSql, [

              'payments',

              ...affectedPaymentIds,

            ])

          }



          const deletePaymentItemsQuery = sql

            .delete()



            .from(Accounting.payment_items.tablename)



            .whereIn(

              Accounting.payment_items.selectOptionColumns.purchase_id,

              itemsToDelete,

            )



            .build()



          await connection.execute(deletePaymentItemsQuery, itemsToDelete)



          // Recreate persisted payment journal entries for affected payments after payment items change



          await regeneratePaymentsJournalEntries(connection, affectedPaymentIds)



          const deleteItemsQuery = sql

            .delete()



            .from(Accounting.purchase_items.tablename)



            .where(Accounting.purchase_items.selectOptionColumns.id)



            .andWhere(Accounting.purchase_items.selectOptionColumns.purchase_id)



            .build()



          for (const itemId of itemsToDelete) {

            await connection.execute(deleteItemsQuery, [itemId, purchaseId])

          }

        }



        for (const item of purchase_items) {

          if (item.id) {

            const updateItemQuery = sql

              .update(Accounting.purchase_items.tablename)



              .set([

                Accounting.purchase_items.selectOptionColumns.product_service,



                Accounting.purchase_items.selectOptionColumns.charts_of_accounts,



                Accounting.purchase_items.selectOptionColumns.description,



                Accounting.purchase_items.selectOptionColumns.quantity,



                Accounting.purchase_items.selectOptionColumns.purchase_price,



                Accounting.purchase_items.selectOptionColumns.discount,



                Accounting.purchase_items.selectOptionColumns.discount_type,



                Accounting.purchase_items.selectOptionColumns.vat,



                Accounting.purchase_items.selectOptionColumns.withholding_tax,



                Accounting.purchase_items.selectOptionColumns.responsibility_center,

              ])



              .where(Accounting.purchase_items.selectOptionColumns.id)



              .build()



            const updateItemValues = [

              item.product_service || null,



              item.charts_of_accounts,



              item.description,



              item.quantity || null,



              item.purchase_price || 0,



              item.discount || 0,



              item.discount_type || null,



              item.vat !== undefined ? item.vat : null,



              item.witholding_tax !== undefined ? item.witholding_tax : null,



              item.responsibility_center || '',



              item.id,

            ]



            await connection.execute(updateItemQuery, updateItemValues)

          } else {

            const itemId = generatePurchaseItemId(purchaseId)

            const itemQuery = sql

              .insert(Accounting.purchase_items.tablename, {

                columns: Accounting.purchase_items.insertColumns,



                prefix: Accounting.purchase_items.prefix,



                isTransaction: true,

              })

              .build()



            const itemValues = [

              itemId,



              purchaseId,



              item.product_service || null,



              item.charts_of_accounts,



              item.description,



              item.quantity || null,



              item.purchase_price || 0,



              item.discount || 0,



              item.discount_type || null,



              item.vat || 0,



              item.witholding_tax || 0,



              item.responsibility_center || '',

            ]



            await connection.execute(itemQuery, itemValues)

          }

        }

      } else if (

        req.body.hasOwnProperty('purchase_items') &&

        purchase_items.length === 0

      ) {

        // Delete payment references first (cascade) so purchase items can be removed



        const purchaseItemIdsQuery = sql

          .select([Accounting.purchase_items.selectOptionColumns.id])



          .from(Accounting.purchase_items.tablename)



          .where(Accounting.purchase_items.selectOptionColumns.purchase_id)



          .build()



        const purchaseItemIds = await Query(

          purchaseItemIdsQuery,

          [purchaseId],

          [Accounting.purchase_items.prefix_],

        )



        const idsToDelete = purchaseItemIds.map((r) => r.id)



        if (idsToDelete.length > 0) {

          // Delete any stored payment journal entries that were based on those payment items.



          const affectedPaymentsQuery = sql

            .select([

              {

                col: Accounting.payment_items.selectOptionColumns.payment_id,

                as: 'payment_id',

              },

            ])



            .from(Accounting.payment_items.tablename)



            .whereIn(

              Accounting.payment_items.selectOptionColumns.purchase_id,

              idsToDelete,

            )



            .build()



          const affectedPayments = await Query(

            affectedPaymentsQuery,



            idsToDelete,



            [Accounting.payment_items.prefix_],

          )



          const affectedPaymentIds = [

            ...new Set(affectedPayments.map((r) => r.payment_id)),

          ]



          if (affectedPaymentIds.length > 0) {

            const placeholders = affectedPaymentIds.map(() => '?').join(',')



            const deletePaymentJournalSql = `DELETE FROM ${Accounting.journal_entries.tablename} WHERE ${Accounting.journal_entries.selectOptionColumns.db_name} = ? AND ${Accounting.journal_entries.selectOptionColumns.db_id} IN (${placeholders})`



            await connection.execute(deletePaymentJournalSql, [

              'payments',

              ...affectedPaymentIds,

            ])

          }



          const deletePaymentItemsQuery = sql

            .delete()



            .from(Accounting.payment_items.tablename)



            .whereIn(

              Accounting.payment_items.selectOptionColumns.purchase_id,

              idsToDelete,

            )



            .build()



          await connection.execute(deletePaymentItemsQuery, idsToDelete)

        }



        // Only delete all items if explicitly provided as empty array and no references exist



        const deleteAllItemsQuery = sql

          .delete()



          .from(Accounting.purchase_items.tablename)



          .where(Accounting.purchase_items.selectOptionColumns.purchase_id)



          .build()



        await connection.execute(deleteAllItemsQuery, [purchaseId])

      }



      if (journal_entries && journal_entries.length > 0 && !journalsSame) {

        const existingEntriesQuery = sql

          .select([Accounting.journal_entries.selectOptionColumns.id])



          .from(Accounting.journal_entries.tablename)



          .where(Accounting.journal_entries.selectOptionColumns.db_name)



          .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)



          .build()



        const existingEntries = await Query(

          existingEntriesQuery,

          ['purchase', purchaseId],

          [Accounting.journal_entries.prefix_],

        )



        const existingEntryIds = existingEntries.map((entry) => entry.id)



        // Only process entry deletions if journal_entries array exists and has entries with IDs



        let entriesToDelete = []



        if (journal_entries && journal_entries.length > 0) {

          const payloadEntryIds = journal_entries

            .filter((entry) => entry.id)

            .map((entry) => entry.id)



          entriesToDelete = existingEntryIds.filter(

            (id) => !payloadEntryIds.includes(id),

          )

        }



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

              'purchase',

              purchaseId,

            ])

          }

        }



        if (journal_entries && journal_entries.length > 0) {

          for (const entry of journal_entries) {

            const type = entry.debit > 0 ? 'debit' : 'credit'



            const amount = entry.debit > 0 ? entry.debit : entry.credit



            if (entry.id) {

              const updateEntryQuery = sql

                .update(Accounting.journal_entries.tablename)



                .set([

                  Accounting.journal_entries.selectOptionColumns.coa_id,



                  Accounting.journal_entries.selectOptionColumns

                    .responsibility_center,



                  Accounting.journal_entries.selectOptionColumns.type,



                  Accounting.journal_entries.selectOptionColumns.amount,

                ])



                .where(Accounting.journal_entries.selectOptionColumns.id)



                .build()



              const updateEntryValues = [

                entry.charts_of_accounts || null,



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

                'purchase',



                purchaseId,



                entry.charts_of_accounts || null,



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

      } else if (

        req.body.hasOwnProperty('journal_entries') &&

        journal_entries.length === 0

      ) {

        // Delete all journal entries for this purchase if explicitly provided as empty array



        const deleteAllEntriesQuery = sql

          .delete()



          .from(Accounting.journal_entries.tablename)



          .where(Accounting.journal_entries.selectOptionColumns.db_name)



          .andWhere(Accounting.journal_entries.selectOptionColumns.db_id)



          .build()



        await connection.execute(deleteAllEntriesQuery, ['purchase', purchaseId])

      }



      if (attachments && attachments.length > 0) {

        const existingAttachmentsQuery = sql

          .select([Accounting.purchase_attachments.selectOptionColumns.id])



          .from(Accounting.purchase_attachments.tablename)



          .where(Accounting.purchase_attachments.selectOptionColumns.purchase_id)



          .build()



        const existingAttachments = await Query(

          existingAttachmentsQuery,

          [purchaseId],

          [Accounting.purchase_attachments.prefix_],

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



            .from(Accounting.purchase_attachments.tablename)



            .where(Accounting.purchase_attachments.selectOptionColumns.id)



            .andWhere(

              Accounting.purchase_attachments.selectOptionColumns.purchase_id,

            )



            .build()



          for (const attachmentId of attachmentsToDelete) {

            await connection.execute(deleteAttachmentsQuery, [

              attachmentId,

              purchaseId,

            ])

          }

        }



        for (const attachment of attachments) {

          // Skip attachments with no file data (empty rows)

          if (!attachment.file && !attachment.name) {

            continue

          }



          // Check if ID is a valid database ID (positive integer, likely small)

          // Client-side temp IDs are typically timestamps (very large numbers)

          const isValidDbId =

            attachment.id &&

            Number.isInteger(Number(attachment.id)) &&

            Number(attachment.id) > 0 &&

            Number(attachment.id) < 1000000000000 // Less than 1 trillion (timestamps are larger)



          if (isValidDbId) {


            const updateAttachmentQuery = sql

              .update(Accounting.purchase_attachments.tablename)



              .set([

                Accounting.purchase_attachments.selectOptionColumns.name,



                Accounting.purchase_attachments.selectOptionColumns.file,



                Accounting.purchase_attachments.selectOptionColumns.remarks,



                Accounting.purchase_attachments.selectOptionColumns.uploaded_by,



                Accounting.purchase_attachments.selectOptionColumns.uploaded_date,

              ])



              .where(Accounting.purchase_attachments.selectOptionColumns.id)



              .build()



            const updateAttachmentValues = [

              attachment.name || null,



              attachment.file || null,



              attachment.remarks || '',



              attachment.uploaded_by || null,



              attachment.uploaded_date || new Date().toISOString().split('T')[0],



              attachment.id,

            ]



            await connection.execute(updateAttachmentQuery, updateAttachmentValues)

          } else {



            const attachmentQuery = sql

              .insert(Accounting.purchase_attachments.tablename, {

                columns: Accounting.purchase_attachments.insertColumns,



                prefix: Accounting.purchase_attachments.prefix,



                isTransaction: true,

              })

              .build()



            const attachmentValues = [

              purchaseId,



              attachment.file || null,



              attachment.name || null,



              attachment.remarks || '',



              attachment.uploaded_by || null,



              attachment.uploaded_date || new Date().toISOString().split('T')[0],

            ]



            await connection.execute(attachmentQuery, attachmentValues)

          }

        }

      } else if (

        req.body.hasOwnProperty('attachments') &&

        attachments.length === 0

      ) {

        // Delete all attachments for this purchase if explicitly provided as empty array



        const deleteAllAttachmentsQuery = sql

          .delete()



          .from(Accounting.purchase_attachments.tablename)



          .where(Accounting.purchase_attachments.selectOptionColumns.purchase_id)



          .build()



        await connection.execute(deleteAllAttachmentsQuery, [purchaseId])

      }



      // Track changes for audit trail using data fetched earlier

      const auditChanges = []



      // Helper function to normalize values for comparison

      const normalizeValue = (val) =>

        val === null || val === undefined ? '' : String(val).trim()

      const normalizeNumber = (val) =>

        val === null || val === undefined ? 0 : parseFloat(val)


      if (currentPurchaseData.length > 0) {

        const current = currentPurchaseData[0]



        if (current.vendor_id !== vendor_id) {

          auditChanges.push(`Vendor ID: ${current.vendor_id} → ${vendor_id}`)

        }



        const currentDocRef = normalizeValue(current.document_reference)

        const newDocRef = normalizeValue(document_reference)

        if (currentDocRef !== newDocRef) {

          auditChanges.push(

            `Doc Ref: ${currentDocRef || 'NULL'} → ${newDocRef || 'NULL'}`,

          )

        }



        const currentTerms = normalizeValue(current.terms)

        const newTerms = normalizeValue(terms)



        if (currentTerms !== newTerms) {

          auditChanges.push(

            `Terms: ${currentTerms || 'NULL'} → ${newTerms || 'NULL'}`,

          )

        }



        const currentDateDelivered = normalizeValue(current.date_delivered)

        const newDateDelivered = normalizeValue(date_delivered)

        if (currentDateDelivered !== newDateDelivered) {

          auditChanges.push(

            `Date Delivered: ${currentDateDelivered || 'NULL'} → ${newDateDelivered || 'NULL'}`,

          )

        }



        const currentDateDue = normalizeValue(current.date_due)

        const newDateDue = normalizeValue(date_due)

        if (currentDateDue !== newDateDue) {

          auditChanges.push(

            `Date Due: ${currentDateDue || 'NULL'} → ${newDateDue || 'NULL'}`,

          )

        }



        const currentRemarks = normalizeValue(current.remarks)

        const newRemarks = normalizeValue(remarks)



        if (currentRemarks !== newRemarks) {

          auditChanges.push(

            `Remarks: ${currentRemarks || 'NULL'} → ${newRemarks || 'NULL'}`,

          )

        }



        if (!moneyEqual(current.total_amount_due, effectiveTotalAmountDue)) {

          auditChanges.push(

            `Total Amount: ${current.total_amount_due} → ${effectiveTotalAmountDue}`,

          )

        }

      }



      // Track purchase items changes using data fetched earlier

      if (purchase_items && purchase_items.length > 0 && !itemsSame) {

        for (let i = 0; i < purchase_items.length; i++) {

          const item = purchase_items[i]

          // The purchase form submits DB column names; accept both shapes.
          const itemAccountId = item.account_id ?? item.charts_of_accounts
          const itemQty = item.qty ?? item.quantity
          const itemPrice = item.price ?? item.purchase_price


          let currentItem = null



          if (item.id) {

            // Find by ID if available

            currentItem = currentItemsData[0]?.find((i) => i.id === item.id)

          } else {

            // If no ID, try to match by account_id and position

            currentItem = currentItemsData[0]?.find(

              (existingItem, index) =>

                numericKey(existingItem.account_id) ===
                  numericKey(itemAccountId) && index === i,

            )



            // If still not found, try to match by account_id only

            if (!currentItem && itemAccountId) {

              currentItem = currentItemsData[0]?.find(

                (existingItem) =>
                  numericKey(existingItem.account_id) ===
                  numericKey(itemAccountId),

              )

            }

          }




          if (currentItem) {

            // Only compare qty if it's provided in the request (not undefined/null)

            if (itemQty !== undefined && itemQty !== null) {

              const currentQty = normalizeNumber(currentItem.quantity)

              const newQty = normalizeNumber(itemQty)



              if (numericKey(currentQty) !== numericKey(newQty)) {

                auditChanges.push(

                  `Item ${currentItem.id} Qty: ${currentQty} → ${newQty}`,

                )

              }

            }



            // Only compare price if it's provided in the request (not undefined/null)

            if (itemPrice !== undefined && itemPrice !== null) {

              const currentPrice = normalizeNumber(currentItem.purchase_price)

              const newPrice = normalizeNumber(itemPrice)



              if (!moneyEqual(currentPrice, newPrice)) {

                auditChanges.push(

                  `Item ${currentItem.id} Price: ${currentPrice} → ${newPrice}`,

                )

              }

            }



            // Only compare description if it's provided in the request (not undefined)

            if (item.description !== undefined) {

              const currentDesc = normalizeValue(currentItem.description)

              const newDesc = normalizeValue(item.description)


              if (currentDesc !== newDesc) {

                auditChanges.push(

                  `Item ${currentItem.id} Desc: ${currentDesc || 'NULL'} → ${newDesc || 'NULL'}`,

                )

              }

            }



            // Only compare responsibility_center if it's provided in the request (not undefined)

            if (item.responsibility_center !== undefined) {

              const currentRespCenter = normalizeValue(

                currentItem.responsibility_center,

              )

              const newRespCenter = normalizeValue(item.responsibility_center)



              if (currentRespCenter !== newRespCenter) {

                auditChanges.push(

                  `Item ${currentItem.id} Resp Center: ${currentRespCenter || 'NULL'} → ${newRespCenter || 'NULL'}`,

                )

              }

            }

          } else {

            auditChanges.push(

              `Added new item: ${normalizeValue(item.description) || 'Unknown'}`,

            )

          }

        }

      }




      if (journal_entries && journal_entries.length > 0 && !journalsSame) {

        const auditJournalEntries = normalizedJournalEntries || journal_entries

        const matchedEntryIds = new Set()

        const currentRows = currentJournalData[0] || []

        for (let i = 0; i < auditJournalEntries.length; i++) {

          const entry = auditJournalEntries[i]

          const type = entry.debit > 0 ? 'debit' : 'credit'

          const amount = entry.debit > 0 ? entry.debit : entry.credit

          let currentEntry = null



          if (entry.id) {

            // Find by ID if available

            currentEntry =
              currentRows.find(
                (row) => row.id === entry.id && !matchedEntryIds.has(row.id),
              ) || null

          }

          if (!currentEntry) {

            // Match among rows not already paired with another payload entry.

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
              unused.find(
                (existingEntry, index) =>
                  sameAccountAndType(existingEntry) && index === i,
              ) ||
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




      // Get existing attachments for comparison

      const existingAttachmentsQuery = sql

        .select([Accounting.purchase_attachments.selectOptionColumns.id])

        .from(Accounting.purchase_attachments.tablename)

        .where(Accounting.purchase_attachments.selectOptionColumns.purchase_id)

        .build()



      const existingAttachments = await Query(

        existingAttachmentsQuery,

        [purchaseId],

        [Accounting.purchase_attachments.prefix_],

      )

      const existingAttachmentIds = existingAttachments.map(

        (attachment) => attachment.id,

      )


      if (attachments && attachments.length > 0) {

        // Filter out attachments with invalid IDs (null, undefined, 'null', 'undefined', empty string)

        const validAttachments = attachments.filter(

          (attachment) =>

            attachment.id &&

            attachment.id !== null &&

            attachment.id !== undefined &&

            attachment.id !== '' &&

            attachment.id !== 'null' &&

            attachment.id !== 'undefined',

        )

        const payloadAttachmentIds = validAttachments.map(

          (attachment) => attachment.id,

        )


        // Find deleted attachments - IDs in DB but not in valid payload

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

         // Check if ID is valid (not null, undefined, empty string, or string 'null')

          const hasValidId =

            attachment.id &&

            attachment.id !== null &&

            attachment.id !== undefined &&

            attachment.id !== '' &&

            attachment.id !== 'null' &&

            attachment.id !== 'undefined'


          if (hasValidId) {


            const currentAttachment = currentAttachmentsData[0]?.find(

              (a) => a.id === attachment.id,

            )


            if (currentAttachment) {

              // Only compare remarks if it's provided in the request (not undefined)

              if (attachment.remarks !== undefined) {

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

                `Added new attachment: ${normalizeValue(attachment.name) || normalizeValue(attachment.fileName) || 'Unknown'}`,

              )

            }

          } else {



            auditChanges.push(

              `Added new attachment: ${normalizeValue(attachment.name) || normalizeValue(attachment.fileName) || 'Unknown'}`,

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

              purchaseId,

              'PURCHASE_UPDATE',

              req.context?.username || null,

              now.toISOString().split('T')[0],

              now.toTimeString().split(' ')[0],

              `UPDATE: ${auditChanges.join(', ')}`,

            ],

          },

        ]



        await Transaction(auditQueries)

      }

      notifyFromController(req, {
        type: 'DOCUMENT_UPDATED',
        module: 'purchase',
        severity: 'info',
        title: `Purchase ${purchaseId} updated`,
        body:
          auditChanges && auditChanges.length > 0
            ? auditChanges.join('; ')
            : `Purchase ${purchaseId} was updated.`,
        link: '/purchase',
        entityType: 'purchase',
        entityId: purchaseId,
        changes: auditChanges || [],
      })

res.status(200).json({

        success: true,



        message: 'Purchase updated successfully',



        data: { id: purchaseId },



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

    console.error('Error updating purchase:', error)



    return res.status(500).json({

      success: false,



      message: 'Server error while updating purchase',



      error:

        process.env.NODE_ENV === 'development'

          ? error.message

          : 'Internal server error',

    })

  }

}

const getPrintPurchases = async (req, res, next) => {

  const { purchase_id } = req.params



  const { copyType } = req.query



  const purchaseIds = purchase_id

    .split(',')

    .map((id) => id.trim())

    .filter((id) => id)



  if (purchaseIds.length === 0) {

    return res.status(400).json({

      success: false,



      message: 'Invalid purchase IDs provided',



      timestamp: new Date().toISOString(),

    })

  }



  try {

    // Fetch company data once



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



    // Fetch purchases with vendor info



    const purchases_query = sql

      .select([

        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.id}`,

          as: 'id',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.vendor_id}`,

          as: 'vendor_id',

        },



        {

          col: `${Master.vendors.tablename}.${Master.vendors.selectOptionColumns.name}`,

          as: 'vendor',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.document_reference}`,

          as: 'doc_ref',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.terms}`,

          as: 'terms',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.date_delivered}`,

          as: 'date_delivered',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.date_due}`,

          as: 'date_due',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.remarks}`,

          as: 'remarks',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.total_amount_due}`,

          as: 'amount_due',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.status}`,

          as: 'status',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.state}`,

          as: 'state',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.created_by}`,

          as: 'created_by',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.checked_by}`,

          as: 'checked_by',

        },



        {

          col: `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.approved_by}`,

          as: 'approved_by',

        },

      ])



      .from(Accounting.purchase.tablename)



      .innerJoin(

        Master.vendors.tablename,

        `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.vendor_id}`,

        `${Master.vendors.tablename}.${Master.vendors.selectOptionColumns.id}`,

      )



      .leftJoin(

        Master.vendors_information.tablename,

        `${Master.vendors_information.tablename}.${Master.vendors_information.selectOptionColumns.vendor_id}`,

        `${Master.vendors.tablename}.${Master.vendors.selectOptionColumns.id}`,

      )



      .whereIn(

        `${Accounting.purchase.tablename}.${Accounting.purchase.selectOptionColumns.id}`,

        purchaseIds,

      )



      .build()



    let purchases = await Query(

      purchases_query,

      [...purchaseIds],

      [

        Accounting.purchase.prefix_,

        Master.vendors.prefix_,

        Master.vendors_information.prefix_,

      ],

    )



    // Resolve signer usernames to full names for the PDF signature block

    const signerConn = await getTenantPool().getConnection()

    try {

      await Promise.all(

        purchases.map(async (p) => {

          p.created_by = await getUserFullName(p.created_by, signerConn, Master)

          p.checked_by = await getUserFullName(p.checked_by, signerConn, Master)

          p.approved_by = await getUserFullName(p.approved_by, signerConn, Master)

        }),

      )

    } finally {

      signerConn.release()

    }



    // Fetch purchase items



    const purchase_items_query = sql

      .select([

        { col: Accounting.purchase_items.selectOptionColumns.id, as: 'id' },



        {

          col: Accounting.purchase_items.selectOptionColumns.purchase_id,

          as: 'purchase_id',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.product_service,

          as: 'product_service_id',

        },



        {

          col: Master.products_service.selectOptionColumns.name,

          as: 'product_service_name',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.charts_of_accounts,

          as: 'charts_of_accounts_id',

        },



        {

          col: Master.charts_of_accounts.selectOptionColumns.name,

          as: 'charts_of_accounts_name',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.description,

          as: 'description',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.quantity,

          as: 'quantity',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.purchase_price,

          as: 'purchase_price',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.discount,

          as: 'discount',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.discount_type,

          as: 'discount_type',

        },



        { col: Master.vat.selectOptionColumns.rate, as: 'vat_rate' },



        {

          col: Master.withholding_tax.selectOptionColumns.rate,

          as: 'withholding_tax_rate',

        },



        {

          col: Accounting.purchase_items.selectOptionColumns.responsibility_center,

          as: 'responsibility_center',

        },

      ])



      .from(Accounting.purchase_items.tablename)



      .leftJoin(

        Master.vat.tablename,

        Accounting.purchase_items.selectOptionColumns.vat,

        Master.vat.selectOptionColumns.id,

      )



      .leftJoin(

        Master.withholding_tax.tablename,

        Accounting.purchase_items.selectOptionColumns.withholding_tax,

        Master.withholding_tax.selectOptionColumns.id,

      )



      .leftJoin(

        Master.products_service.tablename,

        Accounting.purchase_items.selectOptionColumns.product_service,

        Master.products_service.selectOptionColumns.id,

      )



      .innerJoin(

        Master.charts_of_accounts.tablename,

        Accounting.purchase_items.selectOptionColumns.charts_of_accounts,

        Master.charts_of_accounts.selectOptionColumns.id,

      )



      .whereIn(

        Accounting.purchase_items.selectOptionColumns.purchase_id,

        purchaseIds,

      )



      .build()



    let purchase_items = await Query(

      purchase_items_query,

      [...purchaseIds],

      [Accounting.purchase_items.prefix_],

    )



    // Fetch journal entries



    const purchase_journal_query = sql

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



      .whereIn(Accounting.journal_entries.selectOptionColumns.db_id, purchaseIds)



      .build()



    let purchase_journal = await Query(

      purchase_journal_query,

      ['purchase', ...purchaseIds],

      [Accounting.journal_entries.prefix_],

    )



    // Fetch attachments



    const purchase_attachments_query = sql

      .select([

        { col: Accounting.purchase_attachments.selectOptionColumns.id, as: 'id' },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.purchase_id,

          as: 'purchase_id',

        },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.file,

          as: 'file',

        },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.name,

          as: 'name',

        },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.remarks,

          as: 'remarks',

        },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.uploaded_by,

          as: 'uploaded_by',

        },



        {

          col: Accounting.purchase_attachments.selectOptionColumns.uploaded_date,

          as: 'uploaded_date',

        },

      ])



      .from(Accounting.purchase_attachments.tablename)



      .whereIn(

        Accounting.purchase_attachments.selectOptionColumns.purchase_id,

        purchaseIds,

      )



      .build()



    let purchase_attachments = await Query(

      purchase_attachments_query,

      [...purchaseIds],

      [Accounting.purchase_attachments.prefix_],

    )



    // Fetch vendors_information for involved vendors

    const purchaseVendorIds = Array.from(

      new Set(purchases.map((p) => p.vendor_id).filter(Boolean)),

    )

    let vendorsInfoMap = {}

    if (purchaseVendorIds.length > 0) {

      const placeholders = purchaseVendorIds.map(() => '?').join(',')

      const vendors_info_query = `SELECT ${Master.vendors_information.selectOptionColumns.vendor_id} AS vendor_id, ${Master.vendors_information.selectOptionColumns.address} AS address, ${Master.vendors_information.selectOptionColumns.tin} AS tin FROM ${Master.vendors_information.tablename} WHERE ${Master.vendors_information.selectOptionColumns.vendor_id} IN (${placeholders})`

      let vendors_info_rows = await Query(

        vendors_info_query,

        [...purchaseVendorIds],

        [Master.vendors_information.prefix_],

      )

      vendors_info_rows = vendors_info_rows || []

      vendorsInfoMap = vendors_info_rows.reduce((acc, row) => {

        acc[row.vendor_id] = { address: row.address || '', tin: row.tin || '' }

        return acc

      }, {})

    }



    // Group items, journal, and attachments by purchase ID



    const groupedData = purchases.map((purchase) => {

      // merge vendor info

      const vi = vendorsInfoMap[purchase.vendor_id]

      if (vi) {

        purchase.vendor_address = vi.address || purchase.vendor_address || ''

        purchase.vendor_tin = vi.tin || purchase.vendor_tin || ''

      } else {

        purchase.vendor_address = purchase.vendor_address || ''

        purchase.vendor_tin = purchase.vendor_tin || ''

      }

      const purchaseItems = purchase_items.filter(

        (item) => item.purchase_id === purchase.id,

      )



      const purchaseJournal =

        copyType === 'customer'

          ? []

          : purchase_journal.filter((entry) => entry.db_id === purchase.id)



      const mappedItems = purchaseItems.map((item) => {

        const quantity = parseFloat(item.quantity || 1)



        const purchasePrice = parseFloat(item.purchase_price || 0)



        const discount = parseFloat(item.discount || 0)



        const vatRate = parseFloat(item.vat_rate || 0)



        const whtRate = parseFloat(item.withholding_tax_rate || 0)



        const totalPrice = purchasePrice * quantity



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



          unit: 'pcs',



          quantity: quantity,



          purchase_price: purchasePrice,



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



      const mappedJournal = purchaseJournal.map((entry) => {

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

        ...purchase,



        items: mappedItems,



        journal: mappedJournal,



        attachments: purchase_attachments.filter(

          (att) => att.purchase_id === purchase.id,

        ),



        company: company,

      }

    })



    res.status(200).json({

      success: true,



      message: 'Purchases retrieved successfully',



      company: company,



      data: groupedData,



      count: groupedData.length,



      timestamp: new Date().toISOString(),

    })

  } catch (error) {

    console.error('Error fetching purchases:', error)



    return res.status(500).json({

      success: false,



      message: 'Server error while fetching purchases',



      error:

        process.env.NODE_ENV === 'development'

          ? error.message

          : 'Internal server error',

    })

  }

}



const getAgingPayables = async (req, res, next) => {
  try {
    const asOf = req.query.as_of || req.query.asOf || new Date().toISOString().split('T')[0]
    const { dateFrom, dateTo, date_from, date_to } = req.query
    const purchaseDateFrom = dateFrom || date_from
    const purchaseDateTo = dateTo || date_to

    let whereClause = `WHERE p.${Accounting.purchase.selectOptionColumns.state} = 'APPROVED'
        AND (p.${Accounting.purchase.selectOptionColumns.total_amount_due} - COALESCE(paid.amount, 0)) > 0`
    const queryParams = [asOf, asOf]

    const purchaseDateColumn = `DATE(p.${Accounting.purchase.selectOptionColumns.date_delivered})`

    if (purchaseDateFrom) {
      whereClause += ` AND ${purchaseDateColumn} >= ?`
      queryParams.push(purchaseDateFrom)
    }

    if (purchaseDateTo) {
      whereClause += ` AND ${purchaseDateColumn} <= ?`
      queryParams.push(purchaseDateTo)
    }

    const aging_query = `
      SELECT
        p.${Accounting.purchase.selectOptionColumns.id} AS id,
        v.${Master.vendors.selectOptionColumns.name} AS vendor,
        p.${Accounting.purchase.selectOptionColumns.document_reference} AS doc_ref,
        p.${Accounting.purchase.selectOptionColumns.terms} AS terms,
        p.${Accounting.purchase.selectOptionColumns.date_delivered} AS date_delivered,
        p.${Accounting.purchase.selectOptionColumns.date_due} AS date_due,
        p.${Accounting.purchase.selectOptionColumns.total_amount_due} AS total_amount_due,
        COALESCE(paid.amount, 0) AS paid_amount,
        p.${Accounting.purchase.selectOptionColumns.total_amount_due} - COALESCE(paid.amount, 0) AS open_amount,
        COALESCE(
          DATEDIFF(?, COALESCE(
            STR_TO_DATE(p.${Accounting.purchase.selectOptionColumns.date_due}, '%Y-%m-%d'),
            STR_TO_DATE(p.${Accounting.purchase.selectOptionColumns.date_due}, '%m/%d/%Y'),
            STR_TO_DATE(p.${Accounting.purchase.selectOptionColumns.date_due}, '%m-%d-%Y')
          )),
          0
        ) AS days_overdue
      FROM ${Accounting.purchase.tablename} p
      INNER JOIN ${Master.vendors.tablename} v
        ON v.${Master.vendors.selectOptionColumns.id} = p.${Accounting.purchase.selectOptionColumns.vendor_id}
      LEFT JOIN (
        SELECT
          pi.${Accounting.payment_items.selectOptionColumns.purchase_id} AS purchase_id,
          SUM(pi.${Accounting.payment_items.selectOptionColumns.amount_applied}) AS amount
        FROM ${Accounting.payment_items.tablename} pi
        INNER JOIN ${Accounting.payments.tablename} pay
          ON pay.${Accounting.payments.selectOptionColumns.id} = pi.${Accounting.payment_items.selectOptionColumns.payment_id}
        WHERE pay.${Accounting.payments.selectOptionColumns.state} = 'APPROVED'
          AND pay.${Accounting.payments.selectOptionColumns.payment_date} <= ?
        GROUP BY pi.${Accounting.payment_items.selectOptionColumns.purchase_id}
      ) paid ON paid.purchase_id = p.${Accounting.purchase.selectOptionColumns.id}
      ${whereClause}
      ORDER BY days_overdue DESC, p.${Accounting.purchase.selectOptionColumns.id} DESC
    `

    const rows = await Query(aging_query, queryParams)

    const data = rows.map((row) => {
      const days = Math.max(Number(row.days_overdue) || 0, 0)
      let agingBucket = 'Current'
      if (days > 0 && days <= 30) agingBucket = '1-30'
      else if (days > 30 && days <= 60) agingBucket = '31-60'
      else if (days > 60 && days <= 90) agingBucket = '61-90'
      else if (days > 90) agingBucket = '90+'

      return {
        ...row,
        days_overdue: days,
        aging_bucket: agingBucket,
      }
    })

    res.status(200).json({
      success: true,
      message: 'Aging payables retrieved successfully',
      data,
      as_of: asOf,
    })
  } catch (error) {
    console.error('Error fetching aging payables:', error)
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching aging payables',
      error:
        process.env.NODE_ENV === 'development'
          ? error.message
          : 'Internal server error',
    })
  }
}



module.exports = {

  getPurchase,



  getAllPurchase,



  createPurchase,



  updatePurchase,



  updatePurchaseState,



  cancelPurchaseState,



  getPrintPurchases,

  getAgingPayables,

  getPurchaseAttachments,

}

