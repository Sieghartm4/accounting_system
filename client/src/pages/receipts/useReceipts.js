import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { getItemResponsibilityCenter } from '../../utils/responsibilityCenterDefaults'
import {
  computeTotals,
  findMissingAutoAccounts,
  findMissingPaymentAccount,
  round2,
} from '../../utils/taxCalculations'
import { filterActiveMasterRows } from '../../utils/activeMasterFilter'
import { API } from '../../api/endpoints'
import { generateReceiptPDF } from '../../utils/generateReceiptPDF'
import { isPostedDocument, createReversal } from '../../utils/journalLifecycle'
import { getAccessLevel } from '../../utils/routeProtection'
import connectRealtime from '../../utils/realtimeSocket'
import { useNotificationsState } from '../../components/layout/NotificationContext'
import { buildUnreadDocCounts } from '../../hooks/useNotifications'

// Signature of everything that feeds the auto-generated journal entries. It is
// used to tell a real user edit apart from the initial form hydration so that
// loading an existing document never regenerates (and therefore rewrites) the
// stored journal rows.
const buildJournalGenerationSignature = (
  items,
  modeOfPayment = '',
  bankName = '',
) =>
  JSON.stringify({
    mode: modeOfPayment,
    bank: bankName,
    items: (items || []).map((item) => [
      item.id ?? null,
      item.productId ?? '',
      item.coa ?? item.accountId ?? '',
      item.description ?? '',
      item.qty ?? '',
      item.price ?? '',
      item.discount ?? '',
      item.discountType ?? '',
      item.vat ?? '',
      item.vatRate ?? '',
      item.vatType ?? 'VAT-EX',
      item.wht ?? '',
      item.whtRate ?? '',
      item.responsibilityCenter ?? '',
      item.isOther ?? false,
    ]),
  })

// ─────────────────────────────────────────────────────────────────────────────
// Drag to Scroll Hook
// ─────────────────────────────────────────────────────────────────────────────
export function useDragToScroll() {
  const ref = useRef(null)
  const [isDragging, setIsDragging] = useState(false)
  const [startX, setStartX] = useState(0)
  const [scrollLeft, setScrollLeft] = useState(0)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const handleMouseDown = (e) => {
      setIsDragging(true)
      setStartX(e.pageX - element.offsetLeft)
      setScrollLeft(element.scrollLeft)
      element.style.cursor = 'grabbing'
      element.style.userSelect = 'none'
    }

    const handleMouseLeave = () => {
      setIsDragging(false)
      element.style.cursor = 'grab'
      element.style.userSelect = 'auto'
    }

    const handleMouseUp = () => {
      setIsDragging(false)
      element.style.cursor = 'grab'
      element.style.userSelect = 'auto'
    }

    const handleMouseMove = (e) => {
      if (!isDragging) return
      e.preventDefault()
      const x = e.pageX - element.offsetLeft
      const walk = (x - startX) * 2
      element.scrollLeft = scrollLeft - walk
    }

    element.style.cursor = 'grab'
    element.addEventListener('mousedown', handleMouseDown)
    element.addEventListener('mouseleave', handleMouseLeave)
    element.addEventListener('mouseup', handleMouseUp)
    element.addEventListener('mousemove', handleMouseMove)

    return () => {
      element.removeEventListener('mousedown', handleMouseDown)
      element.removeEventListener('mouseleave', handleMouseLeave)
      element.removeEventListener('mouseup', handleMouseUp)
      element.removeEventListener('mousemove', handleMouseMove)
    }
  }, [isDragging, startX, scrollLeft])

  return ref
}

// ─────────────────────────────────────────────────────────────────────────────
// SUMMARY COMPUTATION
// ─────────────────────────────────────────────────────────────────────────────
export function computeSummary(items) {
  const { totals } = computeTotals(items)

  return {
    totalSalesPrice: totals.gross,
    totalDiscount: totals.discount,
    totalDiscounted: totals.discounted,
    totalVAT: totals.vat,
    vatableSales: totals.vatableSales,
    vatExemptSales: totals.vatExemptSales,
    zeroRatedSales: totals.zeroRatedSales,
    totalNoVatDiscount: totals.discountOnVatable,
    totalNetOfVat: totals.netOfVat,
    totalWHT: totals.wht,
    totalAmountDue: totals.amountDue,
  }
}


export const fmt = (n) =>
  n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// ─────────────────────────────────────────────────────────────────────────────
// fileToBase64 utility
// ─────────────────────────────────────────────────────────────────────────────
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    // If file is null or undefined, return null
    if (!file) {
      resolve(null)
      return
    }
    // If file is already a base64 string (from database), return it directly
    if (typeof file === 'string' && file.startsWith('data:')) {
      resolve(file)
      return
    }
    // Otherwise, convert File/Blob to base64
    if (
      typeof file !== 'object' ||
      !(file instanceof File || file instanceof Blob)
    ) {
      resolve(null)
      return
    }
    const reader = new FileReader()
    reader.readAsDataURL(file)
    reader.onload = () => resolve(reader.result)
    reader.onerror = (error) => reject(error)
  })
}

export function findDefaultVatOption(vatOptions) {
  return vatOptions.find(
    (opt) =>
      opt.code === 'No VAT' ||
      opt.name === 'No VAT%' ||
      opt.label?.includes('No VAT'),
  )
}

// vatType (EX/INC) is not persisted, so it is inferred on hydration by
// comparing the stored per-item income credit (grossEx) against both
// formulas: EX -> qty*price, INC -> qty*price/(1+rate).
const inferVatTypeFromJournal = (dbItem, journalRows) => {
  const rate = parseFloat(dbItem.vat_rate) || 0
  const gross = (parseFloat(dbItem.quantity) || 0) * (parseFloat(dbItem.sales_price) || 0)
  if (rate <= 0 || gross <= 0) return 'VAT-EX'

  const credits = (journalRows || []).filter(
    (entry) =>
      entry.type === 'CREDIT' &&
      Number(entry.coa_id) === Number(dbItem.charts_of_accounts_id),
  )
  if (credits.length === 0) return 'VAT-EX'

  const exAmount = gross
  const incAmount = gross / (1 + rate / 100)
  const minDiff = (target) =>
    Math.min(...credits.map((e) => Math.abs((parseFloat(e.amount) || 0) - target)))

  return minDiff(incAmount) < minDiff(exAmount) - 0.005 ? 'VAT-INC' : 'VAT-EX'
}

export function findDefaultWhtOption(whtOptions) {
  return whtOptions.find(
    (opt) =>
      opt.code === 'NON-WHT' ||
      opt.name === 'NON-WHT' ||
      opt.label?.includes('NON-WHT'),
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// useReceiptsForm — main hook for ReceiptsForm state & logic
// ─────────────────────────────────────────────────────────────────────────────
export function useReceiptsForm({
  isViewMode,
  isEditMode,
  isPostedLocked = false,
  receiptData,
  onBack,
  onSuccess,
}) {
  const postedLock = isPostedLocked && !isViewMode
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const idempotencyKeyRef = useRef(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  )

  const [receiptItems, setReceiptItems] = useState([])
  const [journalEntries, setJournalEntries] = useState([])
  const lastJournalGenerationRef = useRef(null)
  const pendingJournalHydrationRef = useRef(null)
  const journalHydrationSettledRef = useRef(true)

  const [customers, setCustomers] = useState([])
  const [customerLoading, setCustomerLoading] = useState(false)
  const [customerError, setCustomerError] = useState('')
  const [selectedCustomer, setSelectedCustomer] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [selectedCustomerId, setSelectedCustomerId] = useState('')

  const [chartsOfAccounts, setChartsOfAccounts] = useState([])
  const [coaLoading, setCoaLoading] = useState(false)
  const [coaError, setCoaError] = useState('')

  const [products, setProducts] = useState([])
  const [productLoading, setProductLoading] = useState(false)
  const [productError, setProductError] = useState('')

  const [vatOptions, setVatOptions] = useState([])
  const [vatLoading, setVatLoading] = useState(false)
  const [vatError, setVatError] = useState('')

  const [whtOptions, setWhtOptions] = useState([])
  const [whtLoading, setWhtLoading] = useState(false)
  const [whtError, setWhtError] = useState('')

  const [modeOfPayment, setModeOfPayment] = useState('')
  const [modeSearch, setModeSearch] = useState('')
  const [collectionDate, setCollectionDate] = useState('')
  const [bankName, setBankName] = useState('')
  const [checkNumber, setCheckNumber] = useState('')
  const [documentReference, setDocumentReference] = useState('')
  const [remarks, setRemarks] = useState('')

  const [attachments, setAttachments] = useState([])
  const [attachmentsLoading, setAttachmentsLoading] = useState(false)
  const [toast, setToast] = useState(null)
  const [imageModal, setImageModal] = useState({ isOpen: false, imageSrc: '' })

  const isDisabled = isViewMode && !isEditMode

  // ── Derived option arrays ──
  // Inactive masters are hidden from the dropdowns, but anything already
  // referenced by the loaded items stays visible (edit/view mode).
  const referencedMasterIds = receiptItems
    .flatMap((item) => [item.coa, item.productId, item.vat, item.wht])
    .filter((v) => v !== '' && v !== null && v !== undefined)
    .map(String)

  const coaOptions = filterActiveMasterRows(
    chartsOfAccounts,
    referencedMasterIds,
  ).map((a) => ({
    label: a.name || a.account_name,
    sublabel: a.code || a.account_code,
    value: a.id,
  }))
  const customerOptions = customers.map((c) => ({
    label: c.name || c.customer_name,
    sublabel: c.code,
    value: c.id,
  }))
  const productOptions = filterActiveMasterRows(
    products,
    referencedMasterIds,
  ).map((p) => ({
    label: p.name || p.product_name,
    sublabel: p.type || p.product_type || p.code || p.product_code,
    value: p.id,
  }))

  // ── Fetch helpers ──
  const fetchCustomers = async () => {
    try {
      setCustomerLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.customer(), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      })
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
      const result = await res.json()
      if (result.success) {
        setCustomers(result.data)
        setCustomerError('')
      } else {
        setCustomerError(result.message || 'Failed to fetch customers')
      }
    } catch (err) {
      setCustomerError(err.message)
    } finally {
      setCustomerLoading(false)
    }
  }

  const createCustomer = async ({
    code,
    name,
    category,
    type,
    status,
    address,
    tin,
    details,
    contact,
  }) => {
    try {
      setCustomerLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.customer(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          code,
          name,
          category,
          type,
          status,
          address,
          tin,
          details,
          contact,
        }),
      })
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.message || `HTTP error! status: ${res.status}`)
      }
      const result = await res.json()
      if (!result.success) {
        throw new Error(result.message || 'Failed to create customer')
      }
      await fetchCustomers()
      return { success: true, data: result.data }
    } catch (err) {
      return { success: false, message: err.message }
    } finally {
      setCustomerLoading(false)
    }
  }

  const createProduct = async ({
    code,
    name,
    type,
    category,
    sales_price,
    purchase_price,
    unit,
  }) => {
    try {
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.productService(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            code,
            name,
            type,
            category,
            sales_price,
            purchase_price,
            unit,
          }),
        },
      )
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(errorData.message || `HTTP error! status: ${res.status}`)
      }
      const result = await res.json()
      if (!result.success) {
        throw new Error(result.message || 'Failed to create product')
      }
      await fetchProducts()
      return { success: true, data: result.data }
    } catch (err) {
      return { success: false, message: err.message }
    }
  }

  const fetchChartsOfAccounts = async () => {
    try {
      setCoaLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.chartsOfAccounts(), {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
      const result = await res.json()
      if (result.success) setChartsOfAccounts(result.data)
      else setCoaError(result.message || 'Failed to fetch charts of accounts')
    } catch (err) {
      setCoaError(err.message)
    } finally {
      setCoaLoading(false)
    }
  }

  const fetchProducts = async () => {
    try {
      setProductLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.productService(), {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
      const result = await res.json()
      if (result.success) setProducts(result.data)
      else setProductError(result.message || 'Failed to fetch products')
    } catch (err) {
      setProductError(err.message)
    } finally {
      setProductLoading(false)
    }
  }

  const fetchVat = async () => {
    try {
      setVatLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.vat(), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      })
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
      const result = await res.json()
      if (result.success) {
        setVatOptions(
          result.data.map((vat) => ({
            label: `${vat.code} - ${vat.name}`,
            value: vat.id,
            rate: parseFloat(vat.rate),
            code: vat.code,
            name: vat.name,
            status: vat.status,
          })),
        )
      } else {
        setVatError(result.message || 'Failed to fetch VAT data')
      }
    } catch (err) {
      setVatError(err.message)
    } finally {
      setVatLoading(false)
    }
  }

  const fetchWht = async () => {
    try {
      setWhtLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.withholdingTax(), {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
      const result = await res.json()
      if (result.success) {
        setWhtOptions(
          result.data.map((wht) => ({
            label: `${wht.code} - ${wht.name}`,
            value: wht.id,
            rate: parseFloat(wht.rate),
            code: wht.code,
            name: wht.name,
            status: wht.status,
          })),
        )
      } else {
        setWhtError(result.message || 'Failed to fetch WHT data')
      }
    } catch (err) {
      setWhtError(err.message)
    } finally {
      setWhtLoading(false)
    }
  }

  const loadVatOnDemand = async () => {
    if (vatOptions.length === 0 && !vatLoading) await fetchVat()
  }

  const loadWhtOnDemand = async () => {
    if (whtOptions.length === 0 && !whtLoading) await fetchWht()
  }

  const fetchReceiptAttachments = useCallback(async (receiptId) => {
    try {
      setAttachmentsLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')

      const response = await fetch(
        API.receiptAttachmentsById(receiptId),
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`)
      }

      const result = await response.json()

      if (result.success) {
        setAttachments(
          result.attachments.map((att) => ({
            id: att.id,
            fileName: att.name || '',
            file: att.file || null,
            remarks: att.remarks || '',
            uploadedBy: att.uploaded_by || 'Current User',
            date: att.uploaded_date || new Date().toLocaleDateString(),
          })),
        )
      } else {
        console.error('Failed to fetch attachments:', result.message)
      }
    } catch (err) {
      console.error('Error fetching receipt attachments:', err)
    } finally {
      setAttachmentsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchCustomers()
    fetchChartsOfAccounts()
    fetchProducts()
  }, [])

  // ── Populate form in view/edit mode ──
  useEffect(() => {
    if ((isViewMode || isEditMode) && receiptData) {
      if (receiptData.data && receiptData.data.length > 0) {
        const receipt = receiptData.data[0]
        setSelectedCustomer(receipt.customer)
        setCustomerSearch(receipt.customer)
        setSelectedCustomerId(receipt.customer_id)
        setDocumentReference(receipt.doc_ref || '')
        setModeOfPayment(receipt.mode || '')
        setModeSearch(receipt.mode || '')
        setCollectionDate(receipt.collection_date || '')
        setBankName(receipt.bank_name || '')
        setCheckNumber(receipt.check_number || '')
        setRemarks(receipt.remarks || '')
      }

      let hydratedItems = []
      const journalRows = receiptData.journal || []

      if (receiptData.items && receiptData.items.length > 0) {
        hydratedItems = receiptData.items.map((item) => ({
          id: item.id,
          productId: item.product_service_id,
          productSearch: item.product_service_name,
          coa: item.charts_of_accounts_id,
          coaSearch: item.charts_of_accounts_name,
          description: item.description || '',
          qty: item.quantity || 1,
          price: parseFloat(item.sales_price) || 0,
          discount: parseFloat(item.discount) || 0,
          discountType: item.discount_type || 'PERCENT',
          vat: parseFloat(item.vat_id) || 0,
          vatSearch: `${item.vat_code || ''} - ${item.vat_name || ''}`,
          vatRate: parseFloat(item.vat_rate) || 0,
          vatType: inferVatTypeFromJournal(item, journalRows),
          wht: parseFloat(item.withholding_tax_id) || 0,
          whtSearch: item.withholding_tax_name
            ? `${item.withholding_tax_code || ''} - ${item.withholding_tax_name}`
            : `${item.withholding_tax_code || ''} - ${item.withholding_tax_rate || ''} %`,
          whtRate: parseFloat(item.withholding_tax_rate) || 0,
          responsibilityCenter: item.responsibility_center || '',
          isOther: false,
        }))
      }

      setReceiptItems(hydratedItems)

      const hydratedReceipt = receiptData.data?.[0]

      lastJournalGenerationRef.current = buildJournalGenerationSignature(
        hydratedItems,
        hydratedReceipt?.mode || '',
        hydratedReceipt?.bank_name || '',
      )

      pendingJournalHydrationRef.current = {
        items: hydratedItems,
        mode: hydratedReceipt?.mode || '',
        bank: hydratedReceipt?.bank_name || '',
      }
      journalHydrationSettledRef.current = false

      if (journalRows.length > 0) {
        setJournalEntries(
          journalRows.map((entry) => ({
            id: entry.id,
            account: entry.coa_id,
            accountSearch: entry.charts_of_accounts_name,
            center: entry.responsibility_center || '',
            debit: entry.type === 'DEBIT' ? parseFloat(entry.amount) || 0 : 0,
            credit: entry.type === 'CREDIT' ? parseFloat(entry.amount) || 0 : 0,
            isManual: false,
          })),
        )
      } else {
        setJournalEntries([])
      }

      if (receiptData.attachments && receiptData.attachments.length > 0) {
        // Set attachments without file data first (metadata only)
        setAttachments(
          receiptData.attachments.map((att) => ({
            id: att.id,
            fileName: att.name || '',
            file: null, // File data will be loaded separately
            remarks: att.remarks || '',
            uploadedBy: att.uploaded_by || 'Current User',
            date: att.uploaded_date || new Date().toLocaleDateString(),
          })),
        )
        // Lazy load attachment file data when in view/edit mode
        if (receiptData.data && receiptData.data.length > 0) {
          const receiptId = receiptData.data[0].id
          fetchReceiptAttachments(receiptId)
        }
      }
    }
  }, [isViewMode, receiptData])

  useEffect(() => {
    // Previously this effect auto-filled VAT/WHT defaults when options loaded.
    // We intentionally do not auto-apply defaults here to keep VAT/WHT blank
    // while the user edits the items. Defaults will be applied only on submit.
  }, [receiptItems, vatOptions, whtOptions])

  // ── Receipt Items CRUD ──
  const addReceiptItem = (isOther = false, defaultResponsibilityCenter = '') => {
    if (vatOptions.length === 0 && !vatLoading) {
      loadVatOnDemand()
    }
    if (whtOptions.length === 0 && !whtLoading) {
      loadWhtOnDemand()
    }

    // Do not auto-assign default VAT/WHT when creating a new row — leave blank
    const defaultVat = null
    const defaultWht = null

    setReceiptItems((prev) => [
      ...prev,
      {
        id: Date.now(),
        productId: '',
        productSearch: '',
        coa: '',
        coaSearch: '',
        description: '',
        qty: 1,
        price: '',
        discount: 0,
        discountType: 'PERCENT',
        vatType: 'VAT-EX',
        vat: '',
        vatSearch: '',
        vatRate: 0,
        wht: '',
        whtSearch: '',
        whtRate: 0,
        responsibilityCenter: defaultResponsibilityCenter || '',
        isOther,
        isNew: true,
      },
    ])
  }

  const removeReceiptItem = (id) =>
    setReceiptItems((prev) => prev.filter((i) => i.id !== id))
  const updateReceiptItem = (id, field, value) =>
    setReceiptItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    )

  // ── Journal Entries CRUD ──
  const addJournalEntry = (defaultResponsibilityCenter = '') =>
    setJournalEntries((prev) => [
      ...prev,
      {
        id: Date.now(),
        account: '',
        accountSearch: '',
        center: defaultResponsibilityCenter || '',
        debit: 0,
        credit: 0,
        isManual: true,
        isNew: true,
      },
    ])

  const removeJournalEntry = (id) =>
    setJournalEntries((prev) => prev.filter((e) => e.id !== id))
  const updateJournalEntry = (id, field, value) =>
    setJournalEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, [field]: value } : e)),
    )

  // ── Attachments CRUD ──
  const addAttachment = () =>
    setAttachments((prev) => [
      ...prev,
      {
        id: Date.now(),
        fileName: '',
        file: null,
        remarks: '',
        uploadedBy: 'Current User',
        date: new Date().toLocaleDateString(),
        isNew: true,
      },
    ])

  const addAttachmentWithFile = (file) =>
    setAttachments((prev) => [
      ...prev,
      {
        id: Date.now(),
        fileName: file.name,
        file: file,
        remarks: '',
        uploadedBy: 'Current User',
        date: new Date().toLocaleDateString(),
        isNew: true,
      },
    ])

  const removeAttachment = (id) =>
    setAttachments((prev) => prev.filter((a) => a.id !== id))
  const updateAttachment = (id, field, value) =>
    setAttachments((prev) =>
      prev.map((att) => (att.id === id ? { ...att, [field]: value } : att)),
    )

  const handleFileChange = (id, file) => {
    if (file) {
      updateAttachment(id, 'fileName', file.name)
      updateAttachment(id, 'file', file)
    }
  }

  // ── Helpers ──
  const hasNewReceiptItems = () => receiptItems.some((item) => item.isNew)

  const calculateJournalBalance = () => {
    const totalDebit = journalEntries.reduce(
      (sum, entry) => sum + (parseFloat(entry.debit) || 0),
      0,
    )
    const totalCredit = journalEntries.reduce(
      (sum, entry) => sum + (parseFloat(entry.credit) || 0),
      0,
    )
    return {
      totalDebit,
      totalCredit,
      isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
    }
  }

  const isAutoGeneratedEntry = (entry) => {
    if (entry.isManual === false) return true
    if (entry.isManual === undefined) {
      const entryAmount = parseFloat(entry.debit) || parseFloat(entry.credit) || 0
      const matchesReceiptItem = receiptItems.some((item) => {
        const itemAmount = parseFloat(item.price) || 0
        const itemCoaId = item.coa || item.account || item.charts_of_accounts_id
        return (
          itemCoaId === entry.account && Math.abs(itemAmount - entryAmount) < 0.01
        )
      })
      const matchesVat = receiptItems.some((item) => {
        const vatAmount = parseFloat(item.vat) || 0
        return (
          vatAmount > 0 &&
          Math.abs(vatAmount - entryAmount) < 0.01 &&
          entry.account &&
          entry.account.toString().toLowerCase().includes('vat')
        )
      })
      const matchesWht = receiptItems.some((item) => {
        const whtAmount = parseFloat(item.wht) || 0
        return (
          whtAmount > 0 &&
          Math.abs(whtAmount - entryAmount) < 0.01 &&
          entry.account &&
          entry.account.toString().toLowerCase().includes('wht')
        )
      })
      const totalReceiptAmount = receiptItems.reduce((sum, item) => {
        const qty = parseFloat(item.qty) || 0
        const price = parseFloat(item.price) || 0
        const discountValue = parseFloat(item.discount) || 0
        const discountType = item.discountType || 'PERCENT'
        const gross = qty * price
        const discAmt =
          discountType === 'PERCENT'
            ? gross * (discountValue / 100)
            : discountValue * qty
        return sum + (gross - discAmt)
      }, 0)
      const isBankEntry =
        entry.account &&
        (entry.account.toString().toLowerCase().includes('cash') ||
          entry.account.toString().toLowerCase().includes('bank')) &&
        Math.abs(totalReceiptAmount - entryAmount) < 0.01
      return matchesReceiptItem || matchesVat || matchesWht || isBankEntry
    }
    return false
  }

  // ── Journal Auto-generation ──
  const generateJournalEntries = useCallback(
    (defaultResponsibilityCenter = '') => {
      const entries = []
      const { lines, totals } = computeTotals(receiptItems)

      const accountName = (a) => (a.name || a.account_name || '').toLowerCase()
      const findAccount = (terms) =>
        chartsOfAccounts.find((a) =>
          terms.some((term) => accountName(a).includes(term)),
        )

      let paymentAccount = null
      if (modeOfPayment === 'CASH') {
        paymentAccount =
          findAccount(['cash on hand']) || findAccount(['petty cash'])
      } else if (modeOfPayment === 'CHECK' || modeOfPayment === 'BANK_TRANSFER') {
        paymentAccount =
          (bankName &&
            chartsOfAccounts.find((a) =>
              accountName(a).includes(bankName.toLowerCase()),
            )) ||
          findAccount(['cash in bank'])
      }

      // Discount/VAT math comes from computeTotals (shared calculator):
      // - income is credited at the pre-discount tax-exclusive amount (grossEx)
      // - output VAT is on the discounted (net) base
      // - cash settles at the discounted total, so the standalone Sales
      //   Discounts debit keeps the entry balanced:
      //   settled + discountBook + wht = grossEx + vat
      const totalSettled = round2(
        totals.grossEx + totals.vat - totals.discountBook - totals.wht,
      )

      // 1. Income (CREDIT) - per item at pre-discount tax-exclusive amount
      // Consolidate entries with same COA and Responsibility Center
      const incomeMap = new Map()
      lines.forEach(({ item, f }) => {
        if (item.coa && f.gross > 0) {
          const selectedCoa = chartsOfAccounts.find((a) => a.id === item.coa)
          if (selectedCoa) {
            const center = getItemResponsibilityCenter(item, defaultResponsibilityCenter)
            const key = `${selectedCoa.id}-${center}`
            if (incomeMap.has(key)) {
              const existing = incomeMap.get(key)
              existing.credit += f.grossEx
            } else {
              incomeMap.set(key, {
                id: Date.now() + Math.random(),
                account: selectedCoa.id,
                accountSearch: selectedCoa.name,
                center: center,
                debit: 0,
                credit: f.grossEx,
                isManual: false,
              })
            }
          }
        }
      })
      incomeMap.forEach((entry) => {
        entries.push({
          ...entry,
          credit: round2(entry.credit),
        })
      })

      // 2. Output VAT (CREDIT) - on the discounted (net) base
      if (totals.vat > 0) {
        const outputVatAccount = findAccount(['output vat'])
        if (outputVatAccount) {
          entries.push({
            id: Date.now() + Math.random(),
            account: outputVatAccount.id,
            accountSearch: outputVatAccount.name,
            center: getItemResponsibilityCenter(
              receiptItems[0],
              defaultResponsibilityCenter,
            ),
            debit: 0,
            credit: totals.vat,
            isManual: false,
          })
        }
      }

      // 3. Creditable Withholding Tax (DEBIT)
      if (totals.wht > 0) {
        const whtAccount = findAccount([
          'creditable withholding tax',
          'creditable witholding tax',
        ])
        if (whtAccount) {
          entries.push({
            id: Date.now() + Math.random(),
            account: whtAccount.id,
            accountSearch: whtAccount.name,
            center: getItemResponsibilityCenter(
              receiptItems[0],
              defaultResponsibilityCenter,
            ),
            debit: totals.wht,
            credit: 0,
            isManual: false,
          })
        }
      }

      // 4. Sales Discounts (DEBIT)
      if (totals.discountBook > 0) {
        const discountAccount = findAccount(['sales discounts'])
        if (discountAccount) {
          entries.push({
            id: Date.now() + Math.random(),
            account: discountAccount.id,
            accountSearch: discountAccount.name,
            center: getItemResponsibilityCenter(
              receiptItems[0],
              defaultResponsibilityCenter,
            ),
            debit: totals.discountBook,
            credit: 0,
            isManual: false,
          })
        }
      }

      // 5. Cash / Bank (DEBIT) - discounted settlement net of WHT
      if (paymentAccount && totalSettled > 0) {
        entries.push({
          id: Date.now() + Math.random(),
          account: paymentAccount.id,
          accountSearch: paymentAccount.name,
          center: getItemResponsibilityCenter(
            receiptItems[0],
            defaultResponsibilityCenter,
          ),
          debit: totalSettled,
          credit: 0,
          isManual: false,
        })
      }

      setJournalEntries(entries)
    },
    [receiptItems, modeOfPayment, bankName, chartsOfAccounts],
  )

  useEffect(() => {
    if (isDisabled || isViewMode) return

    // Hydration schedules state updates that have not been applied yet in
    // this commit. Wait until receiptItems/mode/bank match the hydrated
    // snapshot so a stale render cannot regenerate (and wipe) the stored
    // journal entries.
    const pendingHydration = pendingJournalHydrationRef.current
    if (pendingHydration && !journalHydrationSettledRef.current) {
      const settled =
        receiptItems === pendingHydration.items &&
        modeOfPayment === pendingHydration.mode &&
        bankName === pendingHydration.bank
      if (!settled) return
      journalHydrationSettledRef.current = true
    }

    const signature = buildJournalGenerationSignature(
      receiptItems,
      modeOfPayment,
      bankName,
    )

    // First run only records the baseline (empty form or a document that is
    // still hydrating). Hydration updates the ref itself before this effect
    // runs, so loading an existing document never triggers regeneration.
    if (lastJournalGenerationRef.current === null) {
      lastJournalGenerationRef.current = signature
      return
    }

    if (lastJournalGenerationRef.current === signature) return

    lastJournalGenerationRef.current = signature
    generateJournalEntries()
  }, [
    receiptItems,
    modeOfPayment,
    bankName,
    chartsOfAccounts,
    isDisabled,
    isViewMode,
  ])

  // ── Post / Submit ──

  const handlePostTransaction = async () => {
    if (submittingRef.current) return
    submittingRef.current = true
    setIsSubmitting(true)
    const receiptId = isEditMode && receiptData?.data?.[0]?.id
    try {
      const userData = JSON.parse(sessionStorage.getItem('auth_user') || '{}')
      const createdBy = userData.mu_username || userData.username || 'Unknown User'

      if (!selectedCustomer) {
        setToast({ type: 'warning', message: 'Please select a customer' })
        return
      }
      if (!modeOfPayment) {
        setToast({ type: 'warning', message: 'Please select mode of payment' })
        return
      }
      if (
        (modeOfPayment === 'CHECK' || modeOfPayment === 'BANK_TRANSFER') &&
        !bankName
      ) {
        setToast({ type: 'warning', message: 'Please enter bank name' })
        return
      }

      const hasValidItems = receiptItems.some((item) =>
        item.isOther
          ? item.description.trim() !== '' && item.coa !== ''
          : item.productId !== '',
      )
      if (!hasValidItems) {
        setToast({
          type: 'warning',
          message: 'Please add at least one valid receipt item',
        })
        return
      }

      // Validate VAT-INC items have VAT selected
      const hasVatIncWithoutVat = receiptItems.some(
        (item) => item.vatType === 'VAT-INC' && (!item.vat || item.vat === '' || item.vat === 0)
      )
      if (hasVatIncWithoutVat) {
        setToast({
          type: 'warning',
          message: 'Items with VAT Inclusive pricing must have a VAT rate selected',
        })
        return
      }

      // Guard: auto-generated entries reference standard accounts by name.
      // If one is missing the journal silently becomes unbalanced, so block
      // posting until the chart of accounts has them.
      const missingAccounts = [
        ...findMissingAutoAccounts({
          items: receiptItems,
          chartsOfAccounts,
          side: 'receipts',
        }),
        findMissingPaymentAccount({
          modeOfPayment,
          bankName,
          chartsOfAccounts,
        }),
      ].filter(Boolean)
      if (missingAccounts.length > 0) {
        setToast({
          type: 'error',
          message: `Missing chart of account(s): ${missingAccounts.join(', ')}. Add them before posting.`,
        })
        return
      }

      const totalDebit = journalEntries.reduce(
        (sum, e) => sum + (parseFloat(e.debit) || 0),
        0,
      )
      const totalCredit = journalEntries.reduce(
        (sum, e) => sum + (parseFloat(e.credit) || 0),
        0,
      )
      if (Math.abs(totalDebit - totalCredit) > 0.01) {
        setToast({
          type: 'warning',
          message:
            'Journal entries must be balanced. Total debits must equal total credits.',
        })
        return
      }

      const token = sessionStorage.getItem('authenticated')
      if (!token) {
        setToast({
          type: 'error',
          message: 'No authorization token found. Please login again.',
        })
        return
      }

      const summary = computeSummary(receiptItems)

      // Apply defaults for VAT/WHT only at submit time if item value is blank
      const defaultVatOpt = findDefaultVatOption(vatOptions)
      const defaultWhtOpt = findDefaultWhtOption(whtOptions)

      const preparedReceiptItems = receiptItems.map((item) => ({
        product_id: item.isOther ? null : item.productId || null,
        account_id: item.coa || item.accountId,
        description: item.description,
        qty: item.isOther ? 1 : parseFloat(item.qty) || 0,
        price: parseFloat(item.price) || 0,
        discount: parseFloat(item.discount) || 0,
        discount_type: item.discountType || 'PERCENT',
        vat:
          parseFloat(
            item.vat === '' || item.vat === null || item.vat === undefined
              ? defaultVatOpt?.value || 0
              : item.vat,
          ) || 0,
        wtax:
          parseFloat(
            item.wht === '' || item.wht === null || item.wht === undefined
              ? defaultWhtOpt?.value || 0
              : item.wht,
          ) || 0,
        responsibility_center: item.responsibilityCenter || '',
      }))

      const preparedJournalEntries = journalEntries
        .filter((entry) => !entry.isOther)
        .map((entry) => ({
          account_id: entry.account || entry.accountId,
          responsibility_center: entry.center || '',
          debit: parseFloat(entry.debit) || 0,
          credit: parseFloat(entry.credit) || 0,
        }))

      const preparedAttachments = await Promise.all(
        attachments.map(async (att) => {
          let fileData = null
          if (att.file) {
            if (typeof att.file === 'string' && att.file.startsWith('data:')) {
              fileData = att.file
            } else if (att.file instanceof File || att.file instanceof Blob) {
              fileData = await fileToBase64(att.file)
            }
          }
          return {
            fileName: att.fileName,
            file: fileData,
            remarks: att.remarks,
            uploadedBy: att.uploadedBy,
            date: att.date,
          }
        }),
      )

      const requestData = {
        customer_id: selectedCustomerId,
        document_reference: documentReference,
        payment_date: collectionDate || new Date().toISOString().split('T')[0],
        mode_of_payment: modeOfPayment,
        bank_name: bankName || '',
        check_number: checkNumber || '',
        remarks,
        total_amount_due: summary.totalAmountDue,
        attachments: preparedAttachments,
      }

      // Only send items and journal entries if NOT editing an approved document
      // For approved documents, only safe fields (document_reference, remarks, attachments) can be changed
      if (!postedLock) {
        requestData.receipt_items = preparedReceiptItems
        requestData.journal_entries = preparedJournalEntries
      }

      if (isEditMode && receiptId) {
        requestData.updated_by = createdBy
      } else {
        requestData.created_by = createdBy
      }

      const apiUrl = isEditMode
        ? API.receiptById(receiptId)
        : API.receipt()

      const response = await fetch(apiUrl, {
        method: isEditMode ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(!isEditMode
            ? { 'Idempotency-Key': idempotencyKeyRef.current }
            : {}),
        },
        body: JSON.stringify(requestData),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new Error(
          errorData.message || `HTTP error! status: ${response.status}`,
        )
      }

      const result = await response.json()
      if (result.success) {
        if (!isEditMode) {
          idempotencyKeyRef.current =
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(16).slice(2)}`
        }
        const nextToast = {
          type: 'success',
          message: isEditMode
            ? 'Receipt updated successfully!'
            : 'Receipt created successfully!',
        }
        setToast(nextToast)
        if (onSuccess) await onSuccess(nextToast)
      } else {
        setToast({
          type: 'error',
          message:
            result.message ||
            (isEditMode ? 'Failed to update receipt' : 'Failed to create receipt'),
        })
      }
    } catch (error) {
      console.error('Error posting receipt:', error)
      setToast({ type: 'error', message: 'Error: ' + error.message })
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  return {
    // state
    receiptItems,
    journalEntries,
    attachments,
    attachmentsLoading,
    toast,
    setToast,
    imageModal,
    setImageModal,
    customers,
    customerLoading,
    customerError,
    selectedCustomer,
    customerSearch,
    selectedCustomerId,
    setSelectedCustomer,
    setCustomerSearch,
    setSelectedCustomerId,
    chartsOfAccounts,
    coaLoading,
    coaError,
    products,
    productLoading,
    productError,
    vatOptions: filterActiveMasterRows(vatOptions, referencedMasterIds),
    vatLoading,
    vatError,
    whtOptions: filterActiveMasterRows(whtOptions, referencedMasterIds),
    whtLoading,
    whtError,
    modeOfPayment,
    setModeOfPayment,
    modeSearch,
    setModeSearch,
    collectionDate,
    setCollectionDate,
    bankName,
    setBankName,
    checkNumber,
    setCheckNumber,
    documentReference,
    setDocumentReference,
    remarks,
    setRemarks,
    isDisabled,
    // derived
    coaOptions,
    customerOptions,
    productOptions,
    // actions
    addReceiptItem,
    removeReceiptItem,
    updateReceiptItem,
    addJournalEntry,
    removeJournalEntry,
    updateJournalEntry,
    createCustomer,
    createProduct,
    addAttachment,
    addAttachmentWithFile,
    removeAttachment,
    updateAttachment,
    handleFileChange,
    calculateJournalBalance,
    isAutoGeneratedEntry,
    loadVatOnDemand,
    loadWhtOnDemand,
    handlePostTransaction,
    isSubmitting,
    summary: computeSummary(receiptItems),
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Original useReceipts hook (list-fetching)
// ─────────────────────────────────────────────────────────────────────────────
const useReceipts = () => {
  const [receipts, setReceipts] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const [hasMore, setHasMore] = useState(true)
  const receiptsRef = useRef([])
  const filterRef = useRef({ dateFrom: null, dateTo: null })
  const LIMIT = 50

  // List-page state.
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const [isAdding, setIsAdding] = useState(false)
  const [viewingReceipt, setViewingReceipt] = useState(null)
  const [isEditMode, setIsEditMode] = useState(false)
  const [isPostedEdit, setIsPostedEdit] = useState(false)
  const [toast, setToast] = useState(null)
  const [isSequenceModalOpen, setIsSequenceModalOpen] = useState(false)
  const [pendingDateFrom, setPendingDateFrom] = useState('')
  const [pendingDateTo, setPendingDateTo] = useState('')
  const [activeDateFrom, setActiveDateFrom] = useState(null)
  const [activeDateTo, setActiveDateTo] = useState(null)
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    onConfirm: null,
    title: '',
    message: '',
  })
  const [activeFilter, setActiveFilter] = useState(null)
  const { markReadForDocument, items: notificationItems } = useNotificationsState()

  const showToast = (type, message) => setToast({ type, message })
  const closeToast = () => setToast(null)

  const unreadRowMap = useMemo(
    () => buildUnreadDocCounts(notificationItems, 'receipts'),
    [notificationItems],
  )

  useEffect(() => {
    receiptsRef.current = receipts
  }, [receipts])

  const prependReceipt = useCallback((receipt) => {
    if (!receipt || !receipt.id) return

    setReceipts((prevReceipts) => {
      if (prevReceipts.some((item) => item.id === receipt.id)) {
        return prevReceipts
      }
      return [receipt, ...prevReceipts]
    })
  }, [])

  const fetchReceipts = useCallback(async (isLoadMore = false, filters = {}) => {
    try {
      if (isLoadMore) {
        setLoadingMore(true)
      } else {
        setLoading(true)
      }
      setError(null)

      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')

      const offset = isLoadMore ? receiptsRef.current.length : 0
      const params = new URLSearchParams()
      params.append('offset', offset)
      params.append('limit', LIMIT)

      let queryDateFrom =
        filters.dateFrom !== undefined
          ? filters.dateFrom
          : filterRef.current.dateFrom
      let queryDateTo =
        filters.dateTo !== undefined ? filters.dateTo : filterRef.current.dateTo

      if (filters.dateFrom !== undefined || filters.dateTo !== undefined) {
        filterRef.current = {
          dateFrom: queryDateFrom,
          dateTo: queryDateTo,
        }
      }

      if (queryDateFrom) params.append('dateFrom', queryDateFrom)
      if (queryDateTo) params.append('dateTo', queryDateTo)

      const response = await fetch(
        `${API.receipt()}?${params.toString()}`,
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`)
      const result = await response.json()

      if (!result.success) {
        throw new Error(result.message || 'Failed to fetch receipts')
      }

      if (isLoadMore) {
        setReceipts((prev) => [...prev, ...(result.data || [])])
      } else {
        setReceipts(result.data || [])
      }

      setHasMore(result.hasMore || false)
    } catch (err) {
      setError(err.message)
      if (!isLoadMore) {
        setReceipts([])
      }
    } finally {
      if (isLoadMore) {
        setLoadingMore(false)
      } else {
        setLoading(false)
      }
    }
  }, [])

  const refetchReceipts = useCallback(
    (filters = {}) => {
      fetchReceipts(false, filters)
    },
    [fetchReceipts],
  )

  const loadMore = useCallback(
    (filters = {}) => {
      fetchReceipts(true, filters)
    },
    [fetchReceipts],
  )

  useEffect(() => {
    fetchReceipts(false)
  }, [fetchReceipts])

  // Date filters.
  const applyDateFilters = async () => {
    const from = pendingDateFrom || null
    const to = pendingDateTo || null
    setActiveDateFrom(from)
    setActiveDateTo(to)
    await refetchReceipts({ dateFrom: from, dateTo: to })
  }

  const clearDateFilters = async () => {
    setPendingDateFrom('')
    setPendingDateTo('')
    setActiveDateFrom(null)
    setActiveDateTo(null)
    await refetchReceipts({ dateFrom: null, dateTo: null })
  }

  // Deep-link to a single receipt (?id=...).
  useEffect(() => {
    const id = searchParams.get('id')
    if (!id) return

    const fetchReceipt = async () => {
      try {
        const token = sessionStorage.getItem('authenticated')
        if (!token) throw new Error('No authentication token found')

        const response = await fetch(
          API.receiptById(id),
          {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
          },
        )

        const result = await response.json()
        if (!response.ok)
          throw new Error(result.message || 'Failed to fetch receipt details')

        setViewingReceipt(result)
        setIsEditMode(false)
        markReadForDocument('receipts', [id])
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev)
            next.delete('id')
            return next
          },
          { replace: true },
        )
      } catch (err) {
        showToast('error', err.message || 'Failed to fetch receipt details')
      }
    }

    fetchReceipt()
  }, [searchParams, setSearchParams, markReadForDocument])

  // Realtime prepend.
  useEffect(() => {
    const close = connectRealtime({
      onMessage: (type, data) => {
        if (type === 'receipt_created' && data?.receipt) {
          prependReceipt(data.receipt)
        }
      },
      onError: (err) => console.error('Receipt realtime error', err),
    })

    return close
  }, [prependReceipt])

  // Access-gated checkbox visibility.
  const user = JSON.parse(sessionStorage.getItem('auth_user') || '{}')
  const accessLevel = getAccessLevel('receipts', user)
  const enableCheckboxes =
    accessLevel === 'Check Access' ||
    accessLevel === 'Approve Access' ||
    accessLevel === 'Edit Access' ||
    accessLevel === 'Full Access'

  // Filtering + totals.
  const filteredReceipts = useMemo(() => {
    if (!activeFilter) return receipts

    switch (activeFilter) {
      case 'PREPARED':
        return receipts?.filter((r) => r.state === 'PREPARED') || []
      case 'CHECKED':
        return receipts?.filter((r) => r.state === 'CHECKED') || []
      case 'CANCELLED':
        return receipts?.filter((r) => r.state === 'CANCELLED') || []
      case 'APPROVED':
        return receipts?.filter((r) => r.state === 'APPROVED') || []
      default:
        return receipts
    }
  }, [receipts, activeFilter])

  const filteredTotalAmount = useMemo(
    () =>
      filteredReceipts?.reduce((sum, r) => sum + (parseFloat(r.amount_due) || 0), 0) ||
      0,
    [filteredReceipts],
  )

  // Confirm-modal wiring.
  const openConfirmModal = ({ onConfirm, title, message, type = 'warning' }) =>
    setConfirmModal({
      isOpen: true,
      onConfirm,
      title,
      message,
      type,
    })

  const closeConfirmModal = () =>
    setConfirmModal((prev) => ({ ...prev, isOpen: false }))

  const confirmAndClose = () => {
    if (confirmModal.onConfirm) {
      confirmModal.onConfirm()
    }
    closeConfirmModal()
  }

  const closeSequenceModal = () => setIsSequenceModalOpen(false)

  const openSequenceModal = () => setIsSequenceModalOpen(true)

  const handleSequenceSaved = () =>
    showToast('success', 'Sequence updated. New documents will use it.')

  // Row actions.
  const handleViewReceipt = async (row) => {
    try {
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authentication token found')

      const response = await fetch(
        API.receiptById(row.id),
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )

      const result = await response.json()
      if (!response.ok)
        throw new Error(
          result.message || 'Failed to fetch receipt details',
        )

      setViewingReceipt(result)
      setIsEditMode(false)
      markReadForDocument('receipts', [row.id])
    } catch (err) {
      showToast('error', err.message || 'Failed to fetch receipt details')
    }
  }

  const handleEditReceipt = async (row) => {
    try {
      const posted = isPostedDocument(row.state)
      setIsPostedEdit(posted)

      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authentication token found')

      const response = await fetch(
        API.receiptById(row.id),
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )

      const result = await response.json()
      if (!response.ok)
        throw new Error(
          result.message || 'Failed to fetch receipt details',
        )

      setViewingReceipt(result)
      setIsEditMode(true)
      markReadForDocument('receipts', [row.id])
    } catch (err) {
      showToast('error', err.message || 'Failed to fetch receipt details')
    }
  }

  const handleReverseReceipt = (row) => {
    if (!isPostedDocument(row.state)) {
      showToast(
        'error',
        `Only APPROVED/POSTED transactions can be reversed (current: ${row.state}).`,
      )
      return
    }

    openConfirmModal({
      onConfirm: async () => {
        try {
          const reversed = await createReversal({
            dbName: 'receipts',
            dbId: row.id,
            remarks: 'Reversal initiated from the Receipts module',
          })
          showToast('success', reversed.message || 'Reversal created')
          markReadForDocument('receipts', [row.id])
          navigate('/adjustments')
          await refetchReceipts()
        } catch (err) {
          console.error('Error creating receipt reversal:', err)
          showToast('error', err.message || 'Failed to create reversal')
        }
      },
      title: 'Reverse Receipt',
      message: `Create a REVERSAL for RECEIPT ${row.id}? The original transaction stays unchanged; the reversal (DR/CR mirrored) is created as a PREPARED adjustment and must be approved before it posts to the general journal.`,
      type: 'danger',
    })
  }

  // Bulk checkbox actions.
  const handleApproveSelected = async (selectedRows) => {
    const approvableRows = selectedRows.filter(
      (row) => row.state === 'PREPARED' || row.state === 'CHECKED',
    )

    if (approvableRows.length === 0) {
      showToast('error', 'No receipts are eligible for approval')
      return
    }

    openConfirmModal({
      onConfirm: async () => {
        try {
          const token = sessionStorage.getItem('authenticated')
          if (!token) throw new Error('No authentication token found')

          const updates = approvableRows.map((row) => ({
            id: row.id,
            currentState: row.state,
          }))

          const response = await fetch(
            API.receiptState(),
            {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ updates }),
            },
          )

          const result = await response.json()
          if (!response.ok)
            throw new Error(result.message || 'Failed to approve receipts')

          await refetchReceipts()
          showToast(
            'success',
            result.message ||
              `${approvableRows.length} receipt(s) approved successfully`,
          )
          markReadForDocument(
            'receipts',
            approvableRows.map((row) => row.id),
          )
        } catch (err) {
          showToast('error', err.message || 'Failed to approve receipts')
        }
      },
      title: 'Approve Receipts',
      message: `Are you sure you want to approve ${approvableRows.length} receipt(s)?`,
    })
  }

  const handleCancelSelected = async (selectedRows) => {
    const cancellableRows = selectedRows.filter(
      (row) =>
        row.state !== 'CANCELLED' &&
        row.state !== 'REJECTED' &&
        row.state !== 'APPROVED',
    )

    if (cancellableRows.length === 0) {
      showToast('error', 'No receipts are eligible for cancellation')
      return
    }

    openConfirmModal({
      onConfirm: async () => {
        try {
          const token = sessionStorage.getItem('authenticated')
          if (!token) throw new Error('No authentication token found')

          const updates = cancellableRows.map((row) => ({
            id: row.id,
            currentState: row.state,
          }))

          const response = await fetch(
            API.receiptCancelState(),
            {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ updates }),
            },
          )

          const result = await response.json()
          if (!response.ok)
            throw new Error(result.message || 'Failed to cancel receipts')

          await refetchReceipts()
          showToast(
            'success',
            result.message ||
              `${cancellableRows.length} receipt(s) cancelled successfully`,
          )
          markReadForDocument(
            'receipts',
            cancellableRows.map((row) => row.id),
          )
        } catch (err) {
          showToast('error', err.message || 'Failed to cancel receipts')
        }
      },
      title: 'Cancel Receipts',
      message: `Are you sure you want to cancel ${cancellableRows.length} receipt(s)?`,
      type: 'danger',
    })
  }

  // PDF generation helper.
  const fetchAndDownloadPDF = async (selectedRows, copyType) => {
    try {
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authentication token found')

      const receiptIds = selectedRows
        .map((row) => encodeURIComponent(String(row.id)))
        .join(',')

      const response = await fetch(
        `${API.receiptPrint(receiptIds)}?copyType=${copyType}`,
        {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )

      const result = await response.json()
      if (!response.ok)
        throw new Error(result.message || 'Failed to fetch receipts for printing')

      // Extract the actual receipt data from the response
      const data = result.data || []

      if (!Array.isArray(data))
        throw new Error('Invalid data format received from server')

      // Generate & auto-download PDFs (one per receipt)
      await generateReceiptPDF(data, copyType)

      showToast(
        'success',
        `${data.length} receipt PDF(s) downloaded (${copyType === 'customer' ? 'Customer' : 'Internal'} Copy)`,
      )
    } catch (err) {
      console.error('Error generating receipt PDF:', err)
      showToast('error', err.message || 'Failed to generate PDF')
    }
  }

  // Start-new / form-return wiring.
  const startAdding = () => setIsAdding(true)

  const closeAdding = () => setIsAdding(false)

  const handleFormSuccess = async (nextToast) => {
    if (nextToast) setToast(nextToast)
    await refetchReceipts()
    setIsAdding(false)
    setViewingReceipt(null)
    setIsEditMode(false)
    setIsPostedEdit(false)
  }

  const closeViewing = () => {
    setViewingReceipt(null)
    setIsEditMode(false)
    setIsPostedEdit(false)
  }

  return {
    receipts,
    loading,
    loadingMore,
    error,
    hasMore,
    refetchReceipts,
    prependReceipt,
    loadMore,
    isAdding,
    startAdding,
    closeAdding,
    viewingReceipt,
    isEditMode,
    isPostedEdit,
    closeViewing,
    handleFormSuccess,
    toast,
    closeToast,
    isSequenceModalOpen,
    openSequenceModal,
    closeSequenceModal,
    handleSequenceSaved,
    pendingDateFrom,
    pendingDateTo,
    setPendingDateFrom,
    setPendingDateTo,
    activeDateFrom,
    activeDateTo,
    applyDateFilters,
    clearDateFilters,
    confirmModal,
    closeConfirmModal,
    confirmAndClose,
    unreadRowMap,
    enableCheckboxes,
    activeFilter,
    setActiveFilter,
    filteredReceipts,
    filteredTotalAmount,
    handleViewReceipt,
    handleEditReceipt,
    handleReverseReceipt,
    handleApproveSelected,
    handleCancelSelected,
    fetchAndDownloadPDF,
  }
}

export default useReceipts
