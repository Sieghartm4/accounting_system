import React, { useState, useEffect, useRef, useCallback } from 'react'

import { motion } from 'framer-motion'

import {

  ArrowLeft,

  Save,

  Plus,

  Trash2,

  Minus,

  FileText,

  Paperclip,

  Calculator,

  Layers,

  Landmark,

  Receipt,

  ChevronDown,

  ChevronUp,

  Search,

  Wallet,

  Divide,

} from 'lucide-react'

import ReactDOM from 'react-dom'

import { DynamicToast, RightSideModal } from '../../components/ui'


import useResponsibilityCenter from '../responsibility_center/useResponsibilityCenter'

import { API } from '../../api/endpoints'

// ─────────────────────────────────────────────────────────────────────────────
// Helper to open data URLs (browser blocks direct window.open on data:)
// ─────────────────────────────────────────────────────────────────────────────
const openDataUrl = (dataUrl, fileName = 'attachment') => {
  try {
    const parts = dataUrl.split(',')
    if (parts.length < 2) return
    const mimeMatch = parts[0].match(/:(.*?);/)
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream'
    const bstr = atob(parts[1])
    let n = bstr.length
    const u8arr = new Uint8Array(n)
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n)
    }
    const blob = new Blob([u8arr], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.target = '_blank'
    // For PDFs, let browser decide to view or download
    // For other files, add download attribute with actual file name
    if (!mime.startsWith('application/pdf')) {
      a.download = fileName
    }
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (e) {
    console.error('Failed to open data URL:', e)
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Portal Dropdown
// ─────────────────────────────────────────────────────────────────────────────
const MIN_DROPDOWN_WIDTH = 260



function PortalDropdown({ anchorRef, open, children }) {

  const [style, setStyle] = useState({})



  useEffect(() => {

    if (!open || !anchorRef.current) return

    const update = () => {

      const rect = anchorRef.current.getBoundingClientRect()

      const viewportHeight = window.innerHeight

      const spaceBelow = viewportHeight - rect.bottom

      const spaceAbove = rect.top

      const dropdownMaxH = 240

      const width = Math.max(rect.width, MIN_DROPDOWN_WIDTH)

      let top, maxHeight

      if (spaceBelow >= Math.min(dropdownMaxH, 160) || spaceBelow >= spaceAbove) {

        top = rect.bottom + window.scrollY + 4

        maxHeight = Math.min(dropdownMaxH, spaceBelow - 8)

      } else {

        maxHeight = Math.min(dropdownMaxH, spaceAbove - 8)

        top = rect.top + window.scrollY - maxHeight - 4

      }

      let left = rect.left + window.scrollX

      if (left + width > window.innerWidth - 8)

        left = window.innerWidth - width - 8 + window.scrollX

      setStyle({ top, left, width, maxHeight })

    }

    update()

    window.addEventListener('scroll', update, true)

    window.addEventListener('resize', update)

    return () => {

      window.removeEventListener('scroll', update, true)

      window.removeEventListener('resize', update)

    }

  }, [open, anchorRef])



  if (!open) return null

  return ReactDOM.createPortal(

    <div

      style={{

        position: 'absolute',

        top: style.top,

        left: style.left,

        width: style.width,

        maxHeight: style.maxHeight,

        zIndex: 99999,

        overflowY: 'auto',

        background: '#fff',

        border: '1px solid #e5e7eb',

        borderRadius: '10px',

        boxShadow: '0 10px 40px -6px rgba(0,0,0,0.18)',

      }}

    >

      {children}

    </div>,

    document.body,

  )

}



// ─────────────────────────────────────────────────────────────────────────────

// Reusable SearchableDropdown

// ─────────────────────────────────────────────────────────────────────────────

function SearchableDropdown({

  placeholder,

  value,

  onChange,

  onSelect,

  options,

  inputClassName,

  emptyText = 'No results found',

  disabled = false,

  dropdownFooter,

}) {

  const [open, setOpen] = useState(false)

  const anchorRef = useRef(null)

  const closeTimer = useRef(null)

  const filtered = options.filter(

    (o) =>

      !value ||

      o.label.toLowerCase().includes(value.toLowerCase()) ||

      (o.sublabel || '').toLowerCase().includes(value.toLowerCase()),

  )

  const handleBlur = () => {

    closeTimer.current = setTimeout(() => setOpen(false), 180)

  }

  const handleFocus = () => {

    if (!disabled) {

      clearTimeout(closeTimer.current)

      setOpen(true)

    }

  }

  const handleSelect = (opt) => {

    if (!disabled) {

      clearTimeout(closeTimer.current)

      onSelect(opt)

      setOpen(false)

    }

  }



  if (disabled) {

    return (

      <div className="relative w-full">

        <input

          type="text"

          placeholder={placeholder}

          value={value}

          readOnly

          className={`${inputClassName} cursor-not-allowed text-black`}

          autoComplete="off"

        />

      </div>

    )

  }



  return (

    <div ref={anchorRef} className="relative w-full">

      <input

        type="text"

        placeholder={placeholder}

        value={value}

        onChange={(e) => {

          onChange(e.target.value)

          setOpen(true)

        }}

        onFocus={handleFocus}

        onBlur={handleBlur}

        className={inputClassName}

        autoComplete="off"

      />

      <PortalDropdown anchorRef={anchorRef} open={open}>

        {filtered.length > 0 ? (

          filtered.map((opt, i) => (

            <div

              key={opt.value ?? i}

              onMouseDown={(e) => {

                e.preventDefault()

                handleSelect(opt)

              }}

              className="flex items-center justify-between gap-2 px-3 py-2 text-[12px] font-bold hover:bg-red-50 cursor-pointer transition-colors border-b border-gray-100 last:border-b-0 text-black"

            >

              <span className="truncate flex-1">{opt.label}</span>

              {opt.sublabel && (

                <span className="text-gray-400 text-[10px] font-semibold uppercase tracking-wide flex-shrink-0">

                  {opt.sublabel}

                </span>

              )}

            </div>

          ))

        ) : (

          <div className="px-3 py-3 text-[12px] text-gray-400 text-center">

            {emptyText}

          </div>

        )}

        {dropdownFooter && (

          <div className="px-3 py-2 border-t border-gray-100 bg-gray-50">

            {React.cloneElement(dropdownFooter, {

              onClick: (e) => {

                if (dropdownFooter.props.onClick) {

                  dropdownFooter.props.onClick(e)

                }

                setOpen(false)

              },

            })}

          </div>

        )}

      </PortalDropdown>

    </div>

  )

}



// ─────────────────────────────────────────────────────────────────────────────

// HELPERS — amount computation per line item

//

//  Collection items store only 3 things in the DB (collection_items table):

//    ci_sales_id       → which sales invoice line  (salesItemId)

//    ci_amount         → discounted + VAT − WHT     (amount)

//    ci_witholding_tax → WHT amount                 (whtAmount)

//

//  All other fields (gross, discAmt, vatAmt) are DERIVED for display only.

// ─────────────────────────────────────────────────────────────────────────────

const normalizeTaxRatePercent = (value) => {

  const rate = parseFloat(value) || 0

  return rate > 0 && rate <= 1 ? rate * 100 : rate

}



function computeItemAmounts(

  qty,

  price,

  discountValue,

  discountType,

  vatPct,

  whtPct,

  vatType = 'VAT-EX',

) {

  const gross = qty * price



  // Calculate discount amount based on discount type

  let discAmt

  if (discountType === 'PERCENT') {

    discAmt = gross * (discountValue / 100)

  } else {

    // FIXED amount - apply discount per unit, then multiply by quantity

    discAmt = discountValue * qty

  }



  const discounted = gross - discAmt

  const netBase =

    vatType === 'VAT-INC' && vatPct > 0

      ? discounted / (1 + vatPct / 100)

      : discounted

  const vatAmt =

    vatType === 'VAT-INC' && vatPct > 0

      ? discounted - netBase

      : discounted * (vatPct / 100)

  const whtAmt = netBase * (whtPct / 100)

  const amount = (vatType === 'VAT-INC' ? discounted : netBase + vatAmt) - whtAmt

  return {

    gross: parseFloat(gross.toFixed(2)),

    discAmt: parseFloat(discAmt.toFixed(2)),

    vatAmt: parseFloat(vatAmt.toFixed(2)),

    whtAmount: parseFloat(whtAmt.toFixed(2)), // → ci_witholding_tax

    amount: parseFloat(amount.toFixed(2)), // → ci_amount

  }

}



// ─────────────────────────────────────────────────────────────────────────────

// SUMMARY — derived entirely from pre-computed item fields

// ─────────────────────────────────────────────────────────────────────────────

function computeSummary(items) {

  return items.reduce(

    (acc, item) => ({

      totalGross: acc.totalGross + (item.gross || 0),

      totalDiscount: acc.totalDiscount + (item.discAmt || 0),

      totalCashCollected: acc.totalCashCollected + (item.toPay || 0),

    }),

    {

      totalGross: 0,

      totalDiscount: 0,

      totalCashCollected: 0,

    },

  )

}



const fmt = (n = 0) =>

  Number(n).toLocaleString('en-PH', {

    minimumFractionDigits: 2,

    maximumFractionDigits: 2,

  })



const formatPriceDisplay = (value) => {

  const normalized =

    value === '' || value === null || value === undefined ? '' : String(value)

  if (normalized === '') return ''

  const numeric = parseFloat(normalized)

  return Number.isNaN(numeric) ? '' : fmt(numeric)

}



const parsePriceInput = (input) => {

  if (input === '' || input === null || input === undefined) return ''

  const cleaned = String(input).replace(/[^0-9.]/g, '')

  const parts = cleaned.split('.')

  if (parts.length <= 1) return cleaned

  return `${parts[0]}.${parts[1].slice(0, 2)}`

}



// ─────────────────────────────────────────────────────────────────────────────

// Main Component

// ─────────────────────────────────────────────────────────────────────────────

export default function CollectionsForm({

  onBack,

  onSuccess,

  isViewMode = false,

  isEditMode = false,

  isPostedLocked = false,

  collectionData = null,

  preSelectedSales = null, // New prop for auto-filling from To Be Collected

  preSelectedSalesItems = null, // Fetched sales items for the selected sales

}) {
  const postedLock = isPostedLocked && !isViewMode

  // ── Collection items ──────────────────────────────────────────────────────

  // Each item shape (what lives in state):

  // {

  //   id                 : React key (frontend only)

  //   salesItemId        : id from sales_items    → ci_sales_id (STORED)

  //   invoiceRef         : document_reference       (display only)

  //   description        : product name             (display only)

  //   responsibilityCenter                           (display only)

  //   gross              : qty × price              (display only)

  //   discAmt            : gross × disc%            (display only)

  //   vatAmt             : discounted × vat%        (display only)

  //   whtAmount          : discounted × wht%        → ci_witholding_tax (STORED)

  //   amount             : discounted + vat − wht   → ci_amount (STORED)

  //   isOther            : false for invoice items

  // }

  const [collectionItems, setCollectionItems] = useState([])

  const [journalEntries, setJournalEntries] = useState([])

  const idempotencyKeyRef = useRef(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  )

  const [isSubmitting, setIsSubmitting] = useState(false)

  const submittingRef = useRef(false)



  // ── Remote data ──────────────────────────────────────────────────────────

  const [customers, setCustomers] = useState([])

  const [customerLoading, setCustomerLoading] = useState(false)

  const [customerError, setCustomerError] = useState('')

  const [selectedCustomer, setSelectedCustomer] = useState('')

  const [customerSearch, setCustomerSearch] = useState('')



  const [chartsOfAccounts, setChartsOfAccounts] = useState([])



  const {

    responsibilityCenters,

    loading: responsibilityCentersLoading,

    error: responsibilityCentersError,

  } = useResponsibilityCenter()



  const responsibilityCenterOptions = responsibilityCenters.map((center) => ({

    label: center.name || '',

    sublabel: center.department || '',

    value: center.name || '',

  }))



  const [bulkResponsibilityCenter, setBulkResponsibilityCenter] = useState('')



  const [isCollectionItemsCollapsed, setIsCollectionItemsCollapsed] = useState(false)

  const [isJournalEntriesCollapsed, setIsJournalEntriesCollapsed] = useState(false)

  const [isBasicDetailsCollapsed, setIsBasicDetailsCollapsed] = useState(false)



  // ── Payment / header fields ───────────────────────────────────────────────

  const [modeOfPayment, setModeOfPayment] = useState('')

  const [modeSearch, setModeSearch] = useState('')

  const [bankName, setBankName] = useState('')

  const [checkNumber, setCheckNumber] = useState('')

  const [documentReference, setDocumentReference] = useState('')

  const [collectionDate, setCollectionDate] = useState('')

  const [remarks, setRemarks] = useState('')



  const [attachments, setAttachments] = useState([])

  const [attachmentsLoading, setAttachmentsLoading] = useState(false)

  const fileInputRef = useRef(null)

  // ── Attachment helpers ────────────────────────────────────────────────────

  const fetchCollectionAttachments = useCallback(async (collectionId) => {
    try {
      setAttachmentsLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')

      const res = await fetch(API.collectionsAttachmentsById(collectionId), {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
      const result = await res.json()

      if (result.success) {
        const attachmentsWithFiles = result.data.map((att) => ({
          id: att.id,
          fileName: att.name || '',
          file: att.file || null,
          remarks: att.remarks || '',
          uploadedBy: att.uploaded_by || 'Current User',
          date: att.uploaded_date || new Date().toLocaleDateString(),
        }))

        setAttachments(attachmentsWithFiles)
      }
    } catch (err) {
      console.error('Error fetching collection attachments:', err)
      setToast({
        type: 'error',
        message: 'Failed to load attachments',
      })
    } finally {
      setAttachmentsLoading(false)
    }
  }, [])

  const handleAddAttachmentClick = () => {
    fileInputRef.current?.click()
  }

  const handleFileInputChange = (e) => {
    const file = e.target.files[0]
    if (file) {
      addAttachmentWithFile(file)
    }
    // Reset the input so the same file can be selected again if needed
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }


  const [toast, setToast] = useState(null)

  const [imageModal, setImageModal] = useState({ isOpen: false, imageSrc: '' })



  // ── Sales invoice modal ───────────────────────────────────────────────────

  const [isModalOpen, setIsModalOpen] = useState(false)

  const [salesData, setSalesData] = useState([])

  const [salesDataLoading, setSalesDataLoading] = useState(false)

  const [salesDataError, setSalesDataError] = useState('')

  const [selectedSales, setSelectedSales] = useState([])



  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false)

  const [customerForm, setCustomerForm] = useState({

    code: '',

    name: '',

    category: '',

    type: '',

    address: '',

    tin: '',

    details: '',

    contact: '',

    status: 'active',

  })



  const formatTinInput = (value) => {

    const digits = String(value || '')

      .replace(/\D/g, '')

      .slice(0, 14)



    if (digits.length === 0) return ''

    if (digits.length <= 3) return digits



    const parts = []

    // 3-3-3-5 format

    parts.push(digits.slice(0, 3))

    if (digits.length > 3) parts.push(digits.slice(3, 6))

    if (digits.length > 6) parts.push(digits.slice(6, 9))

    if (digits.length > 9) parts.push(digits.slice(9, 14))



    return parts.join('-')

  }



  const openCustomerModal = () => {

    setCustomerForm({

      code: '',

      name: '',

      category: '',

      type: '',

      address: '',

      tin: '',

      details: '',

      contact: '',

      status: 'active',

    })

    setIsCustomerModalOpen(true)

  }



  const closeCustomerModal = () => {

    setIsCustomerModalOpen(false)

    setCustomerForm({

      code: '',

      name: '',

      category: '',

      type: '',

      address: '',

      tin: '',

      details: '',

      contact: '',

      status: 'active',

    })

  }



  const handleCustomerFormSubmit = async (e) => {

    e.preventDefault()

    try {

      const token = sessionStorage.getItem('authenticated')

      if (!token) throw new Error('No authorization token found')



      const payload = {

        ...customerForm,

        tin: customerForm.tin?.replace(/\D/g, '').slice(0, 14),

        contact: customerForm.contact?.slice(0, 15),

      }

      const res = await fetch(API.customer(), {

        method: 'POST',

        headers: {

          'Content-Type': 'application/json',

          Authorization: `Bearer ${token}`,

        },

        body: JSON.stringify(payload),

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

      const createdCustomer = result.data

      setSelectedCustomer(createdCustomer.id || '')

      setCustomerSearch(createdCustomer.name || createdCustomer.code || '')

      setToast({

        type: 'success',

        message: `Customer "${createdCustomer.name || createdCustomer.code}" added successfully.`,

      })

      closeCustomerModal()

    } catch (err) {

      setToast({

        type: 'error',

        message: err.message || 'Failed to create customer',

      })

    }

  }



  const modeOfPaymentOptions = [

    'CASH',

    'CHECK',

    'BANK_TRANSFER',

    'CARD',

    'E-WALLET',

    'OTHERS',

  ]



  const coaOptions = chartsOfAccounts.map((a) => ({

    label: a.name || a.account_name,

    sublabel: a.code || a.account_code,

    value: a.id,

  }))

  const customerOptions = customers.map((c) => ({

    label: c.name || c.customer_name,

    sublabel: c.code,

    value: c.id,

  }))



  // ── Fetchers ──────────────────────────────────────────────────────────────

  const fetchCustomers = async () => {

    try {

      setCustomerLoading(true)

      const token = sessionStorage.getItem('authenticated')

      if (!token) throw new Error('No authorization token found')

      const res = await fetch(API.customer(), {

        headers: { Authorization: `Bearer ${token}` },

      })

      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)

      const result = await res.json()

      if (result.success) setCustomers(result.data)

      else setCustomerError(result.message || 'Failed to fetch customers')

    } catch (err) {

      setCustomerError(err.message)

    } finally {

      setCustomerLoading(false)

    }

  }



  const fetchChartsOfAccounts = async () => {

    try {

      const token = sessionStorage.getItem('authenticated')

      if (!token) throw new Error('No authorization token found')

      const res = await fetch(

        API.chartsOfAccounts(),

        { headers: { Authorization: `Bearer ${token}` } },

      )

      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)

      const result = await res.json()

      if (result.success) setChartsOfAccounts(result.data)

    } catch (err) {

      console.error('COA fetch error:', err.message)

    }

  }



  const fetchSalesData = async () => {

    try {

      setSalesDataLoading(true)

      setSalesDataError('')

      const token = sessionStorage.getItem('authenticated')

      if (!token) throw new Error('No authorization token found')

      const res = await fetch(

        `${API.collectionsSalesCollection()}/`,

        {

          headers: {

            'Content-Type': 'application/json',

            Authorization: `Bearer ${token}`,

          },

        },

      )

      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)

      const result = await res.json()

      if (result.success) setSalesData(result.data || [])

      else setSalesDataError(result.message || 'Failed to fetch sales data')

    } catch (err) {

      setSalesDataError(err.message)

    } finally {

      setSalesDataLoading(false)

    }

  }



  useEffect(() => {

    fetchCustomers()

    fetchChartsOfAccounts()

  }, [])

  useEffect(() => {

    if (isModalOpen) {

      fetchSalesData()

      setSelectedSales([])

    }

  }, [isModalOpen])



  // Auto-fill form from preSelectedSales (To Be Collected feature)

  useEffect(() => {

    if (

      preSelectedSales &&

      preSelectedSales.length > 0 &&

      !isViewMode &&

      !isEditMode &&

      customers.length > 0

    ) {

      const firstSale = preSelectedSales[0]

      const customerName = firstSale.customer_name || firstSale.customer || ''

      const matchingCustomer = customers.find(

        (c) =>

          c.name === customerName ||

          c.customer_name === customerName ||

          c.code === customerName,

      )



      if (matchingCustomer) {

        setSelectedCustomer(matchingCustomer.id)

        setCustomerSearch(matchingCustomer.name || matchingCustomer.customer_name)

      } else {

        setSelectedCustomer('')

        setCustomerSearch(customerName)

      }



      // Fetch sales data directly for partial payments (new logic)

      if (preSelectedSales && preSelectedSales.length > 0) {

        const salesIds = preSelectedSales.map(sale => {

          // Handle both object and string/number ID formats

          if (typeof sale === 'object' && sale !== null) {

            return sale.id || sale.sales_number || sale.doc_ref

          }

          return sale

        }).filter(id => id !== undefined && id !== null && id !== '')


        const fetchSalesData = async () => {

          try {

            const token = sessionStorage.getItem('authenticated')

            if (!token) throw new Error('No authorization token found')



            const queryParams = new URLSearchParams()

            salesIds.forEach((id) => {

              queryParams.append('sales_id', id)

            })



            const url = `${API.collectionsSalesCollection()}?${queryParams.toString()}`

            const response = await fetch(url, {

              headers: {

                'Content-Type': 'application/json',

                Authorization: `Bearer ${token}`,

              },

            })

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`)

            const result = await response.json()

            if (!result.success)

              throw new Error(result.message || 'Failed to fetch sales data')

            const newItems = result.data.map((s) => {

              const totalDue = parseFloat(s.total_amount_due) || 0

              const paidAmount = parseFloat(s.collected_amount) || 0

              const pendingCollections = parseFloat(s.pending_collections) || 0

              const remainingBalance = totalDue - paidAmount - pendingCollections



              return {

                id: Date.now() + Math.random(),

                salesItemId: s.id,

                invoiceRef: s.document_reference || '',

                remarks: s.remarks || '',

                gross: totalDue,

                paidAmount: paidAmount,

                pendingCollections: pendingCollections,

                toPay: remainingBalance, // Auto-calculate: amount due - paid amount - pending collections

                discAmt: 0,

                amount: remainingBalance,

                isOther: false,

              }

            })



            setCollectionItems(newItems)

          } catch (error) {

            console.error('Error fetching sales data:', error)

            setCollectionItems([])

          }

        }



        fetchSalesData()

      }

    }

  }, [preSelectedSales, isViewMode, isEditMode, customers])



  // Populate form with collection data when in view or edit mode

  useEffect(() => {

    if ((isViewMode || isEditMode) && collectionData) {

      let collection = null

      if (collectionData.data && collectionData.data.length > 0) {

        collection = collectionData.data[0]

      } else if (collectionData.data && collectionData.data.id) {

        collection = collectionData.data

      } else if (collectionData.id) {

        collection = collectionData


      } else if (typeof collectionData === 'object' && collectionData !== null) {

        collection = collectionData


      }



      if (collection) {

        setSelectedCustomer(collection.customer || '')

        setCustomerSearch(collection.customer || '')

        setDocumentReference(collection.doc_ref || '')

        setModeOfPayment(collection.mode_of_payment || '')

        setModeSearch(collection.mode_of_payment || '')

        setBankName(collection.bank_name || '')

        setCheckNumber(collection.check_number || '')

        setCollectionDate(collection.collection_date || '')

        setRemarks(collection.remarks || '')

      } else {

      }



      // Populate collection items

      if (collectionData.items && collectionData.items.length > 0) {


        const items = collectionData.items.map((item) => ({

          id: item.id,

          salesItemId: item.sales_id,

          invoiceRef: item.invoice_ref || '',

          remarks: item.remarks || '',

          gross: parseFloat(item.invoice_amount || item.gross || 0),

          paidAmount: parseFloat(item.collected_amount || 0),

          pendingCollections: parseFloat(item.pending_collections || 0),

          toPay: parseFloat(item.amount_applied || item.amount || 0),

          discAmt: 0,

          amount: parseFloat(item.amount_applied || item.amount || 0),

          isOther: false,

        }))

        setCollectionItems(items)

      } else {


      }



      // Populate journal entries

      if (collectionData.journal && collectionData.journal.length > 0) {


        const journal = collectionData.journal.map((entry) => ({

          id: entry.id,

          account: entry.coa_id,

          accountSearch: entry.charts_of_accounts_name,

          center: entry.responsibility_center || '',

          debit: entry.type === 'DEBIT' ? parseFloat(entry.amount) || 0 : 0,

          credit: entry.type === 'CREDIT' ? parseFloat(entry.amount) || 0 : 0,

          isManual: false,

        }))

        setJournalEntries(journal)

      } else {

      }



      // Populate attachments (metadata only, lazy-load file data)

      if (collectionData.attachments && collectionData.attachments.length > 0) {

        const attachments = collectionData.attachments.map((att) => {


          return {

            id: att.id,

            fileName: att.name || '', // Server now correctly sends name as filename

            file: null, // Lazy-load file data later

            remarks: att.remarks || '',

            uploadedBy: att.uploaded_by || 'Current User',

            date: att.uploaded_date || new Date().toLocaleDateString(),

          }

        })

        setAttachments(attachments)

        // Lazy-load attachment file data
        const collectionId = collectionData.data?.[0]?.id || collectionData.id
        if (collectionId) {
          fetchCollectionAttachments(collectionId)
        }

      } else {

      }

    } else {


    }

  }, [isViewMode, isEditMode, collectionData, fetchCollectionAttachments])



  // ── Item helpers ──────────────────────────────────────────────────────────

  const removeCollectionItem = (id) =>

    setCollectionItems((prev) => prev.filter((i) => i.id !== id))

  const updateCollectionItem = (id, field, value) =>

    setCollectionItems((prev) =>

      prev.map((i) => (i.id === id ? { ...i, [field]: value } : i)),

    )

  const toggleSalesSelection = (saleId) =>

    setSelectedSales((prev) =>

      prev.includes(saleId) ? prev.filter((id) => id !== saleId) : [...prev, saleId],

    )



  // ── Add selected invoices → fetch their line items → map to collection items ──

  const handleAddSelectedSales = async () => {

    try {

      if (selectedSales.length === 0) {

        setToast({

          type: 'warning',

          message: 'Please select at least one sales invoice',

        })

        return

      }

      const token = sessionStorage.getItem('authenticated')

      if (!token) throw new Error('No authorization token found')



      const queryParams = new URLSearchParams()

      selectedSales.forEach((id) => queryParams.append('sales_id', id))



      const response = await fetch(

        `${API.collectionsSalesCollection()}?${queryParams.toString()}`,

        {

          headers: {

            'Content-Type': 'application/json',

            Authorization: `Bearer ${token}`,

          },

        },

      )

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`)

      const result = await response.json()



      if (!result.success)

        throw new Error(result.message || 'Failed to fetch sales items')



      // ── Map sales → collection items for partial payments ──────────────────────

      //  For partial payments, we now work with sales records directly

      //  The user can specify how much to apply to each sales invoice

      const newItems = result.data.map((s) => {

        const totalDue = parseFloat(s.total_amount_due) || 0

        const paidAmount = parseFloat(s.collected_amount) || 0

        const pendingCollections = parseFloat(s.pending_collections) || 0

        const remainingBalance = totalDue - paidAmount - pendingCollections



        return {

          id: Date.now() + Math.random(),

          salesItemId: s.id, // → ci_sales_id (now using sales ID)

          customer: s.customer || '', // display only

          invoiceRef: s.document_reference || '', // display only

          terms: s.terms || '', // display only

          dateDelivered: s.date_delivered || '', // display only

          dateDue: s.date_due || '', // display only

          remarks: s.remarks || '', // display only

          gross: totalDue, // display only - total amount due

          paidAmount: paidAmount, // display only - amount already paid

          pendingCollections: pendingCollections, // display only - pending collections not yet approved

          discAmt: 0, // display only

          vatAmt: 0, // display only

          whtAmount: 0, // → ci_witholding_tax

          amount: remainingBalance, // → ci_amount_applied (default to remaining balance)

          isOther: false,

        }

      })



      // Clear existing collection items

      setCollectionItems([])

      // Add new items to collection

      setCollectionItems([...newItems])

      setIsModalOpen(false)

      setSelectedSales([])

      setToast({

        type: 'success',

        message: `${newItems.length} item(s) added from sales invoice`,

      })

    } catch (error) {

      console.error('Error adding selected sales:', error)

      setToast({ type: 'error', message: 'Error: ' + error.message })

    }

  }



  // ── Journal entry helpers ─────────────────────────────────────────────────

  const addJournalEntry = () =>

    setJournalEntries((prev) => [

      ...prev,

      {

        id: Date.now(),

        account: '',

        accountSearch: '',

        center: '',

        debit: 0,

        credit: 0,

        isManual: true,

      },

    ])

  const removeJournalEntry = (id) =>

    setJournalEntries((prev) => prev.filter((e) => e.id !== id))

  const updateJournalEntry = (id, field, value) =>

    setJournalEntries((prev) =>

      prev.map((e) => (e.id === id ? { ...e, [field]: value } : e)),

    )



  // ── Attachment helpers ────────────────────────────────────────────────────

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

      },

    ])

  const removeAttachment = (id) =>

    setAttachments((prev) => prev.filter((a) => a.id !== id))

  const updateAttachment = (id, field, value) =>

    setAttachments((prev) =>

      prev.map((att) => (att.id === id ? { ...att, [field]: value } : att)),

    )

  const handleFileChange = (id, file) => {

    if (file && file instanceof File) {

      updateAttachment(id, 'fileName', file.name)

      updateAttachment(id, 'file', file)

    } else if (file) {

      console.error('Invalid file object provided to handleFileChange:', file)

      setToast({

        type: 'error',

        message: 'Invalid file selected. Please choose a valid file.',

      })

    }

  }



  const summary = computeSummary(collectionItems)



  // ── Auto-generate journal entries ─────────────────────────────────────────

  //

  // Settlement entry per item:

  //   DR Cash/Bank = amount due less the withholding certificate

  //   DR Creditable WHT = the certificate amount

  //   CR Accounts Receivable = the full invoice balance being settled

  // ─────────────────────────────────────────────────────────────────────────

  const generateJournalEntries = () => {

    if (collectionItems.length === 0) {

      setJournalEntries([])

      return

    }



    const entries = []



    // Resolve cash/payment account using normalized mode labels and COA names.

    const normalizedMode = String(modeOfPayment || '')

      .trim()

      .toUpperCase()

      .replace(/[\s/-]+/g, '_')

    const accountLabel = (account) =>

      String(

        account.name || account.account_name || account.coa_name || '',

      ).toLowerCase()

    const findAccount = (terms) =>

      chartsOfAccounts.find((account) => {

        const label = accountLabel(account)

        return terms.some((term) => label.includes(term))

      })



    let paymentAccount = null

    if (normalizedMode === 'CASH' || normalizedMode.includes('CASH')) {

      paymentAccount =

        findAccount(['cash on hand']) ??

        findAccount(['cash and cash equivalents']) ??

        findAccount(['cash account']) ??

        findAccount(['cash'])

    } else if (

      normalizedMode === 'CHECK' ||

      normalizedMode.includes('BANK') ||

      normalizedMode.includes('CHECK')

    ) {

      if (bankName) {

        paymentAccount = findAccount([String(bankName).toLowerCase()])

      }

      paymentAccount ??= findAccount([

        'cash in bank',

        'bank account',

        'savings',

        'checking',

        'bank',

      ])

    }



    const arAccount = chartsOfAccounts.find((a) =>

      accountLabel(a).includes('accounts receivable'),

    )



    let totalCash = 0

    let totalAR = 0



    collectionItems

      .filter((i) => !i.isOther)

      .forEach((item) => {

        const invoiceAmount = Number(item.toPay || 0) // Use toPay amount from user input

        totalCash += invoiceAmount

        totalAR += invoiceAmount

      })



    // DR Cash / Bank — one combined entry

    if (paymentAccount && totalCash > 0) {

      entries.push({

        id: Date.now() + Math.random(),

        account: paymentAccount.id,

        accountSearch: paymentAccount.name,

        center: '',

        debit: parseFloat(totalCash.toFixed(2)),

        credit: 0,

        isManual: false,

      })

    }



    // CR Accounts Receivable — one combined entry

    if (arAccount && totalAR > 0) {

      entries.push({

        id: Date.now() + Math.random(),

        account: arAccount.id,

        accountSearch: arAccount.name,

        center: '',

        debit: 0,

        credit: parseFloat(totalAR.toFixed(2)),

        isManual: false,

      })

    }



    setJournalEntries(entries)

  }



  useEffect(() => {

    // Only auto-generate journal entries when NOT in view or edit mode;
    // in edit mode the DB-loaded entries (including responsibility center)
    // take precedence, and regenerating would blank them.

    if (!isViewMode && !isEditMode) {

      generateJournalEntries()

    }

  }, [

    collectionItems,

    modeOfPayment,

    bankName,

    chartsOfAccounts,

    isViewMode,

    isEditMode,

  ])



  // ── Post Transaction ──────────────────────────────────────────────────────

  const fileToBase64 = (file) =>

    new Promise((resolve, reject) => {

      // Handle already base64-encoded strings
      if (typeof file === 'string' && file.startsWith('data:')) {
        resolve(file)
        return
      }

      // Handle null or undefined
      if (!file) {
        resolve(null)
        return
      }

      // Validate that file is a Blob/File object
      if (!(file instanceof Blob)) {
        reject(new Error('Invalid file: parameter is not a Blob or File object'))
        return
      }



      const reader = new FileReader()

      reader.readAsDataURL(file)

      reader.onload = () => resolve(reader.result)

      reader.onerror = (err) => reject(err)

    })



  const handlePostTransaction = async () => {

    if (submittingRef.current) return

    submittingRef.current = true

    setIsSubmitting(true)

    try {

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

      if (collectionItems.filter((i) => !i.isOther).length === 0) {

        setToast({

          type: 'warning',

          message: 'Please add at least one collection item from a sales invoice',

        })

        return

      }



      // Validate that all collection items have toPay > 0

      const invalidItems = collectionItems.filter((i) => !i.isOther && (!i.toPay || i.toPay <= 0))

      if (invalidItems.length > 0) {

        setToast({

          type: 'warning',

          message: 'All collection items must have a "To Collect" amount greater than 0',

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



      // Check if journal entries are balanced

      const totalDebit = journalEntries.reduce(

        (sum, entry) => sum + (parseFloat(entry.debit) || 0),

        0,

      )

      const totalCredit = journalEntries.reduce(

        (sum, entry) => sum + (parseFloat(entry.credit) || 0),

        0,

      )



      if (Math.abs(totalDebit - totalCredit) > 0.01) {

        // Allow for small floating point differences

        setToast({

          type: 'warning',

          message:

            'Journal entries must be balanced. Total debits must equal total credits.',

        })

        return

      }



      const userData = JSON.parse(sessionStorage.getItem('auth_user') || '{}')

      const createdBy = userData.mu_username || userData.username || 'Unknown User'



      // ── collection_items payload — ONLY what the DB schema stores ──

      //   ci_sales_id       → salesItemId (now sales ID for partial payments)

      //   ci_amount_applied → toPay        (amount to apply to this sales invoice)

      const preparedItems = collectionItems

        .filter((item) => !item.isOther)

        .map((item) => ({

          sales_id: item.salesItemId,

          amount_applied: item.toPay,

        }))



      const preparedJournalEntries = journalEntries.map((entry) => ({

        account_id: entry.account || '',

        responsibility_center: entry.center || '',

        debit: parseFloat(entry.debit) || 0,

        credit: parseFloat(entry.credit) || 0,

      }))



      const preparedAttachments = await Promise.all(

        attachments.map(async (att) => {

          try {

            let fileData = null



            // Only convert to base64 if it's a File object (new attachment)

            if (att.file && att.file instanceof File) {

              fileData = await fileToBase64(att.file)

            } else if (

              att.file &&

              typeof att.file === 'string' &&

              att.file.startsWith('data:')

            ) {

              // Already a base64 string (existing attachment), use as-is

              fileData = att.file

            }



            return {

              // Map client structure to server structure

              // Server expects: file (base64 string), name (filename)

              file: fileData,

              name: att.fileName || '',

              remarks: att.remarks || '',

              uploadedBy: att.uploadedBy || 'Current User',

              uploaded_date: att.date || new Date().toLocaleDateString(),

              // Include ID for update operations

              id: att.id || null,

            }

          } catch (error) {

            console.error('Error processing attachment:', att.fileName, error)

            throw new Error(

              `Failed to process attachment "${att.fileName}": ${error.message}`,

            )

          }

        }),

      )



      // ── collections header payload — matches DB columns exactly ──

      // c_customer_id, c_document_reference, c_mode_of_payment,

      // c_bank_name, c_check_number, c_collection_date, c_remarks, c_created_by

      const requestPayload = {

        customer_id: selectedCustomer,

        document_reference: documentReference,

        mode_of_payment: modeOfPayment,

        bank_name: bankName || '',

        check_number: checkNumber || '',

        collection_date: collectionDate || new Date().toISOString().split('T')[0],

        remarks,

        total_amount_due: summary.totalCashCollected,

        attachments: preparedAttachments,

      }

      // Only send items and journal entries if NOT editing an approved document
      // For approved documents, only safe fields (document_reference, remarks, attachments) can be changed
      if (!postedLock) {
        requestPayload.collection_items = preparedItems
        requestPayload.journal_entries = preparedJournalEntries
      }



      // Add ID and updated_by for edit mode

      let collectionId = null

      if (isEditMode && collectionData) {

        collectionId = collectionData.data?.[0]?.id || collectionData.id

        if (collectionId) {

          requestPayload.id = collectionId

          requestPayload.updated_by = createdBy

        }

      } else {

        requestPayload.created_by = createdBy

      }



      const url =

        isEditMode && collectionId

          ? API.collectionsById(collectionId)

          : API.collections()



      const method = isEditMode && collectionId ? 'PUT' : 'POST'



      const response = await fetch(url, {

        method: method,

        headers: {

          'Content-Type': 'application/json',

          Authorization: `Bearer ${token}`,

          ...(method === 'POST'
            ? { 'Idempotency-Key': idempotencyKeyRef.current }
            : {}),

        },

        body: JSON.stringify(requestPayload),

      })



      if (!response.ok) {

        const errorData = await response.json().catch(() => ({}))

        throw new Error(

          errorData.message || `HTTP error! status: ${response.status}`,

        )

      }



      const result = await response.json()

      if (result.success) {

        if (method === 'POST') {
          idempotencyKeyRef.current =
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(16).slice(2)}`
        }

        const action = isEditMode ? 'updated' : 'posted'

        const nextToast = {

          type: 'success',

          message: `Collection ${action} successfully!`,

        }

        setToast(nextToast)

        if (onSuccess) await onSuccess(nextToast)

      } else {

        const action = isEditMode ? 'update' : 'post'

        setToast({

          type: 'error',

          message: result.message || `Failed to ${action} collection`,

        })

      }

    } catch (error) {

      console.error('Error posting collection:', error)

      setToast({ type: 'error', message: 'Error: ' + error.message })

    } finally {

      submittingRef.current = false

      setIsSubmitting(false)

    }

  }



  // ── Styles ────────────────────────────────────────────────────────────────

  const inputBase =

    'w-full px-3 py-1.5 rounded-lg text-[12px] font-bold outline-none transition-all ' +

    (isViewMode

      ? 'bg-gray-100 border border-gray-300 text-black cursor-not-allowed'

      : 'bg-gray-50 border border-gray-200 text-black focus:ring-1 focus:ring-red-500')

  const tableInput =

    'w-full rounded-md px-1 py-1 text-[13px] font-bold text-center outline-none ' +

    (isViewMode

      ? 'bg-gray-100 border border-gray-300 text-black cursor-not-allowed'

      : 'bg-gray-50/50 focus:ring-1 focus:ring-red-400')

  const fadeInUp = {

    hidden: { opacity: 0, y: 15 },

    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },

  }



  const totalDebit = journalEntries.reduce(

    (s, e) => s + (parseFloat(e.debit) || 0),

    0,

  )

  const totalCredit = journalEntries.reduce(

    (s, e) => s + (parseFloat(e.credit) || 0),

    0,

  )

  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01



  return (

    <div className="h-full flex flex-col overflow-x-hidden bg-[#F3F4F6]">

      <style

        dangerouslySetInnerHTML={{

          __html: `

          .custom-table-scroller::-webkit-scrollbar { height: 6px; width: 6px; }

          .custom-table-scroller::-webkit-scrollbar-track { background: #f1f1f1; border-radius: 10px; }

          .custom-table-scroller::-webkit-scrollbar-thumb { background: #1a1a1a; border-radius: 10px; }

          .custom-table-scroller::-webkit-scrollbar-thumb:hover { background: #dc2626; }

          .sidebar-scroll::-webkit-scrollbar { width: 4px; }

          .sidebar-scroll::-webkit-scrollbar-track { background: transparent; }

          .sidebar-scroll::-webkit-scrollbar-thumb { background: #374151; border-radius: 4px; }

          .summary-tooltip { display: none; }

          .summary-row:hover .summary-tooltip { display: block; }

          .posted-lock-zone input, .posted-lock-zone select, .posted-lock-zone button, .posted-lock-zone [role="combobox"] { pointer-events: none !important; }

          .posted-lock-zone { opacity: .8; }

        `,

        }}

      />



      {toast && (

        <DynamicToast

          type={toast.type}

          message={toast.message}

          onClose={() => setToast(null)}

        />

      )}



      <RightSideModal

        isOpen={isCustomerModalOpen}

        onClose={closeCustomerModal}

        title="Create New Customer"

      >

        <form onSubmit={handleCustomerFormSubmit} className="space-y-6">

          <div className="space-y-4">

            <div>

              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">

                Customer Code <span className="text-red-600">*</span>

              </label>

              <input

                type="text"

                value={customerForm.code}

                onChange={(e) =>

                  setCustomerForm({ ...customerForm, code: e.target.value })

                }

                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"

                placeholder="Enter customer code..."

                required

              />

            </div>



            <div>

              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">

                Customer Name <span className="text-red-600">*</span>

              </label>

              <input

                type="text"

                value={customerForm.name}

                onChange={(e) =>

                  setCustomerForm({ ...customerForm, name: e.target.value })

                }

                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"

                placeholder="Enter customer name..."

                required

              />

            </div>



            <div>

              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">

                Category

              </label>

              <input

                type="text"

                value={customerForm.category}

                onChange={(e) =>

                  setCustomerForm({ ...customerForm, category: e.target.value })

                }

                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"

                placeholder="Enter category..."

              />

            </div>



            <div>

              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">

                Type

              </label>

              <select

                value={customerForm.type}

                onChange={(e) =>

                  setCustomerForm({ ...customerForm, type: e.target.value })

                }

                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all appearance-none cursor-pointer"

              >

                <option value="">Select type...</option>

                <option value="individual">Individual</option>

                <option value="partnership">Partnership</option>

                <option value="corporation">Corporation</option>

                <option value="government">Government</option>

                <option value="non-profit">Non-Profit</option>

              </select>

            </div>



            <div>

              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">

                Address

              </label>

              <input

                type="text"

                value={customerForm.address}

                onChange={(e) =>

                  setCustomerForm({ ...customerForm, address: e.target.value })

                }

                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"

                placeholder="Enter address..."

              />

            </div>



            <div>

              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">

                TIN <span className="text-red-600">*</span>{' '}

                <span className="text-[9px] text-gray-400">(max 15 chars)</span>

              </label>

              <input

                type="text"

                value={customerForm.tin}

                onChange={(e) =>

                  setCustomerForm({

                    ...customerForm,

                    tin: formatTinInput(e.target.value),

                  })

                }

                inputMode="numeric"

                maxLength={18}

                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"

                placeholder="Enter TIN (XXX-XXX-XXX-XXX-XXX)"

                required

              />

            </div>



            <div>

              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">

                Details

              </label>

              <textarea

                value={customerForm.details}

                onChange={(e) =>

                  setCustomerForm({ ...customerForm, details: e.target.value })

                }

                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all min-h-[120px]"

                placeholder="Enter additional details..."

              />

            </div>



            <div>

              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">

                Contact{' '}

                <span className="text-[9px] text-gray-400">(max 15 chars)</span>

              </label>

              <input

                type="text"

                value={customerForm.contact}

                onChange={(e) =>

                  setCustomerForm({

                    ...customerForm,

                    contact: e.target.value.slice(0, 15),

                  })

                }

                maxLength={15}

                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"

                placeholder="Enter contact number..."

              />

            </div>

          </div>



          <div className="flex gap-3 pt-4">

            <button

              type="button"

              onClick={closeCustomerModal}

              className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 text-xs font-black rounded-xl hover:bg-gray-200 transition-all uppercase tracking-widest"

            >

              Cancel

            </button>

            <button

              type="submit"

              className="flex-1 px-4 py-3 bg-black text-white text-xs font-black rounded-xl hover:bg-red-600 transition-all uppercase tracking-widest flex items-center justify-center gap-2"

            >

              <Plus size={14} />

              Create Customer

            </button>

          </div>

        </form>

      </RightSideModal>



      {/* TOP NAV */}

      <div className="flex items-center justify-between flex-shrink-0 mb-2">

        <nav

          className="cursor-pointer px-4 py-2 bg-gray-600 text-white text-[12px] font-black rounded-lg hover:bg-gray-700 transition-all uppercase tracking-[2px] flex items-center gap-2 shadow-md shadow-gray-200"

          onClick={onBack}

        >

          <ArrowLeft size={17} />

          <span className="text-white">Go Back</span>

        </nav>
        <div className="flex flex-wrap items-center gap-3">
          <div className="p-2 bg-black rounded-lg text-red-500 shadow-lg shadow-black/20">
            <Layers size={24} />
          </div>
          <h1 className="text-4xl font-black text-black tracking-tighter leading-tight self-center">
            <span className="text-red-600 italic">Collections</span>
          </h1>
        </div>
        {!isViewMode && (

          <div className="flex gap-2 items-center">

            {postedLock && (

              <span className="px-3 py-1.5 bg-amber-100 border border-amber-400 text-amber-800 text-[11px] font-black rounded-lg uppercase tracking-wide">

                APPROVED - only remarks, attachments &amp; reference editable

              </span>

            )}

            <button className="px-4 py-2 bg-white border border-gray-200 text-[12px] font-black text-gray-400 rounded-lg hover:bg-gray-50 transition-all uppercase">

              Save Draft

            </button>

            <button

              onClick={handlePostTransaction}

              disabled={isSubmitting}

              className="px-6 py-2 bg-green-600 text-white text-[12px] font-black rounded-lg hover:bg-green-700 transition-all uppercase tracking-[2px] flex items-center gap-2 shadow-md shadow-green-200 disabled:opacity-60 disabled:cursor-not-allowed"

            >

              <Save size={14} /> {isSubmitting ? 'Saving...' : isEditMode ? 'Update Receipt' : 'Post Transaction'}

            </button>

          </div>

        )}
        {isViewMode &&(
          <div>
          </div>
        )}
      </div>



      {/* BODY */}

      <div className="flex-1 flex flex-col gap-2 min-h-0">

        <div className="flex-1 flex gap-2 min-h-0">

          {/* LEFT SIDEBAR - SUMMARY */}

          <aside className="w-full flex-shrink-0 flex flex-col gap-2 h-full max-w-[18%]">

            <section className="bg-white rounded-xl border border-red-200 shadow-md overflow-hidden flex-1 flex flex-col min-h-0">

              {/* Prominent Header */}

              <div className="px-4 py-3 bg-gradient-to-r from-red-600 to-red-700 text-white flex items-center justify-between border-b border-red-800 shadow-sm flex-shrink-0">

                <div className="flex items-center gap-2">

                  <Calculator size={18} className="text-red-100" />

                  <h3 className="text-sm font-bold tracking-tight">

                    Financial Summary

                  </h3>

                </div>

                <span className="text-xs bg-zinc-900 text-zinc-100 px-2.5 py-0.5 rounded-full border border-zinc-800 font-mono font-semibold">

                  PHP (₱)

                </span>

              </div>



              {/* Financial Summary Items */}

              <div className="custom-table-scroller overflow-y-auto min-h-0 flex-1 custom-scrollbar p-3.5 py-2 space-y-1.5">

                {/* 1. Total Sales Price */}

                <SummaryRow

                  label="Total Sales Price:"

                  value={fmt(summary.totalGross)}

                />



                {/* 2. Total Discount (-) */}

                <SummaryRow

                  label="Total Discount:"

                  value={fmt(summary.totalDiscount)}

                  badge="(-)"

                  badgeColor="text-red-500"

                  valuePrefix="-"

                  textColor="text-red-600"

                />



                {/* 3. Total Discounted Amount - Red Left Border + Bottom Zinc Line */}

                <SummaryRow

                  label="Total Discounted Amount:"

                  value={fmt(summary.totalGross - summary.totalDiscount)}

                  containerClassName="p-2 rounded-md bg-red-50/70 border-l-3 border-red-500 my-1"

                />

              </div>



              {/* TOTAL AMOUNT HERO BOX */}

              <div className="p-3.5 pt-1 flex-shrink-0">

                <div className="h-[2px] w-full bg-red-600 rounded-full mb-2" />



                <div className="p-3 bg-gradient-to-br from-red-600 via-red-600 to-red-700 rounded-lg text-white shadow-md border-l-4 border-zinc-900 relative overflow-hidden">

                  <div className="flex items-center justify-between mb-1">

                    <span className="bg-zinc-900 text-zinc-100 px-2.5 py-0.5 rounded text-xs font-black tracking-wider uppercase border border-zinc-800 shadow-sm flex items-center gap-1">

                      <Wallet size={11} className="text-red-500" />

                      TOTAL AMOUNT

                    </span>

                  </div>



                  <div className="text-right w-full min-w-0">

                    <TotalHeroAmount value={summary.totalCashCollected} fmt={fmt} />



                    <p className="text-xs text-red-100/90 mt-0.5 font-medium">

                      Amount to be collected

                    </p>

                  </div>

                </div>

              </div>

            </section>

          </aside>



          {/* MAIN CONTENT */}

          <main className="flex-1 overflow-y-auto custom-table-scroller space-y-4 pr-1 min-h-0">

            <motion.div

              initial="hidden"

              animate="visible"

              variants={fadeInUp}

              className="space-y-4"

            >

              {/* BASIC DETAILS */}

              <section className="bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden">

                <div className="px-4 py-2.5 bg-zinc-900 text-white flex items-center justify-between">

                  <div className="flex items-center gap-2.5">

                    <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center font-semibold text-sm">

                      <Landmark size={14} />

                    </div>

                    <h2 className="text-base font-bold tracking-tight">

                      Basic Details

                    </h2>

                  </div>

                  <button

                    onClick={() =>

                      setIsBasicDetailsCollapsed(!isBasicDetailsCollapsed)

                    }

                    className="text-white bg-red-600 hover:bg-red-700 p-2 rounded-lg transition-colors"

                    title={isBasicDetailsCollapsed ? 'Expand' : 'Collapse'}

                  >

                    {isBasicDetailsCollapsed ? (

                      <ChevronDown size={16} />

                    ) : (

                      <ChevronUp size={16} />

                    )}

                  </button>

                </div>

                {!isBasicDetailsCollapsed && (

                  <div className="p-4">

                    <div

                      className={`grid gap-4 ${modeOfPayment === 'CHECK' || modeOfPayment === 'BANK_TRANSFER' ? 'grid-cols-1 md:grid-cols-3' : 'grid-cols-1 md:grid-cols-4'}`}

                    >

                      {/* Customer Selection */}

                      <div>

                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">

                          Customer Name <span className="text-red-500">*</span>

                        </label>

                        {isViewMode || postedLock ? (

                          <div className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800">

                            {customerSearch || 'No customer selected'}

                          </div>

                        ) : customerLoading ? (

                          <div className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800">

                            Loading customers...

                          </div>

                        ) : (

                          <SearchableDropdown

                            placeholder="Select Customer..."

                            value={customerSearch}

                            onChange={(v) => {

                              setCustomerSearch(v)

                              setSelectedCustomer('')

                            }}

                            onSelect={(opt) => {

                              setSelectedCustomer(opt.value)

                              setCustomerSearch(opt.label)

                            }}

                            options={customerOptions}

                            inputClassName={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${!customerSearch ? 'border-red-500' : 'border-zinc-300'}`}

                            emptyText={customerError || 'No customers found'}

                            dropdownFooter={

                              <button

                                type="button"

                                onMouseDown={(e) => e.preventDefault()}

                                onClick={openCustomerModal}

                                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-black text-white text-[11px] font-black rounded-xl hover:bg-red-600 transition-all"

                              >

                                <Plus size={12} /> Add Customer

                              </button>

                            }

                          />

                        )}

                      </div>



                      {/* Reference Number */}

                      <div>

                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">

                          Reference / Official Receipt No.

                        </label>

                        <input

                          type="text"

                          placeholder="e.g. OR-100234"

                          value={documentReference}

                          onChange={(e) => setDocumentReference(e.target.value)}

                          disabled={isViewMode}

                          className={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${isViewMode ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''} ${!documentReference ? 'border-red-500' : 'border-zinc-300'}`}

                        />

                      </div>



                      {/* Mode of Payment */}

                      <div>

                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">

                          Mode of Payment <span className="text-red-500">*</span>

                        </label>

                        {isViewMode || postedLock ? (

                          <div className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800">

                            {modeSearch || 'No mode selected'}

                          </div>

                        ) : (

                          <SearchableDropdown

                            placeholder="Select Mode..."

                            value={modeSearch}

                            onChange={(v) => {

                              setModeSearch(v)

                              setModeOfPayment('')

                            }}

                            onSelect={(opt) => {

                              setModeOfPayment(opt.value)

                              setModeSearch(opt.label)

                            }}

                            options={modeOfPaymentOptions.map((m) => ({

                              label: m,

                              value: m,

                            }))}

                            inputClassName={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${!modeOfPayment ? 'border-red-500' : 'border-zinc-300'}`}

                            emptyText="No modes found"

                          />

                        )}

                      </div>



                      {/* Collection Date */}

                      <div>

                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">

                          Collection Date <span className="text-red-500">*</span>

                        </label>

                        <input

                          type="date"

                          value={collectionDate}

                          onChange={(e) => setCollectionDate(e.target.value)}

                          disabled={isViewMode || postedLock}

                          className={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${isViewMode ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''} ${!collectionDate ? 'border-red-500' : 'border-zinc-300'}`}

                        />

                      </div>



                      {/* Bank Name (conditional) */}

                      {(modeOfPayment === 'CHECK' ||

                        modeOfPayment === 'BANK_TRANSFER') && (

                          <div>

                            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">

                              Bank Name

                            </label>

                            <input

                              type="text"

                              placeholder="Bank Name"

                              value={bankName}

                              onChange={(e) => setBankName(e.target.value)}

                              disabled={isViewMode || postedLock}

                              className={`w-full bg-white border border-zinc-300 rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${isViewMode ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''}`}

                            />

                          </div>

                        )}



                      {/* Check Number (conditional) */}

                      {(modeOfPayment === 'CHECK' ||

                        modeOfPayment === 'BANK_TRANSFER') && (

                          <div>

                            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">

                              Check #

                            </label>

                            <input

                              type="text"

                              placeholder="Check #"

                              value={checkNumber}

                              onChange={(e) => setCheckNumber(e.target.value)}

                              disabled={isViewMode || postedLock}

                              className={`w-full bg-white border border-zinc-300 rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${isViewMode ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''}`}

                            />

                          </div>

                        )}

                    </div>

                  </div>

                )}

              </section>

              {/* 1. COLLECTION ITEMS */}

              <section className={`bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden ${postedLock ? 'posted-lock-zone' : ''}`}>

                <div className="px-4 py-2.5 bg-zinc-900 text-white flex flex-wrap items-center justify-between gap-3">

                  <div className="flex items-center gap-2.5">

                    <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center font-semibold text-sm">

                      <Receipt size={14} />

                    </div>

                    <div>

                      <h2 className="text-base font-bold tracking-tight">

                        Collection Items

                      </h2>

                    </div>

                  </div>

                  <div className="flex items-center gap-3">

                    <div className="relative">
                      <div className="pl-7">
                        {/* Search Card Container with white/light background and subtle border */}
                        <div className="flex items-center bg-white border border-gray-300 rounded-lg px-2.5 py-1 shadow-sm focus-within:ring-2 focus-within:ring-red-500 focus-within:border-transparent transition-all">
                          {/* Connected Search Icon */}
                          <svg
                            className="w-4 h-4 text-gray-400 mr-2 flex-shrink-0"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            viewBox="0 0 24 24"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                          </svg>

                          {/* SearchableDropdown with transparent input styling */}
                          <SearchableDropdown
                            placeholder="Resp. Center to All"
                            value={bulkResponsibilityCenter}
                            onChange={setBulkResponsibilityCenter}
                            onSelect={(opt) => {
                              setBulkResponsibilityCenter(opt.value)
                              journalEntries.forEach((entry) =>
                                updateJournalEntry(entry.id, 'center', opt.value),
                              )
                            }}
                            options={responsibilityCenterOptions}
                            inputClassName="w-full bg-transparent text-gray-900 placeholder-gray-400 text-[11px] font-medium outline-none border-none focus:ring-0 p-0"
                            emptyText={
                              responsibilityCentersError ||
                              'No responsibility centers found'
                            }
                            disabled={isViewMode}
                          />
                        </div>
                      </div>

                    </div>

                    <button

                      onClick={() =>

                        setIsCollectionItemsCollapsed(!isCollectionItemsCollapsed)

                      }

                      className="text-white bg-red-600 hover:bg-red-700 p-2 rounded-lg transition-colors"

                      title={isCollectionItemsCollapsed ? 'Expand' : 'Collapse'}

                    >

                      {isCollectionItemsCollapsed ? (

                        <ChevronDown size={16} />

                      ) : (

                        <ChevronUp size={16} />

                      )}

                    </button>

                  </div>

                </div>



                {!isCollectionItemsCollapsed && (

                  <>

                    <div className="overflow-x-auto custom-scrollbar">

                      <table

                        className="w-full text-left text-xs"

                        style={{ tableLayout: 'fixed', minWidth: 1200 }}

                      >
                        <colgroup><col style={{ width: '10%' }} /><col style={{ width: '15%' }} /><col style={{ width: '15%' }} /><col style={{ width: '12%' }} /><col style={{ width: '12%' }} /><col style={{ width: '12%' }} /><col style={{ width: '12%' }} /><col style={{ width: '6%' }} /></colgroup>
                        <thead className="bg-zinc-100 border-b border-zinc-200 uppercase font-bold text-zinc-700 tracking-wider">

                          <tr>

                            <th className="py-3 px-2 text-center">ID</th>

                            <th className="py-3 px-2 text-center">Doc Ref</th>

                            <th className="py-3 px-2 text-center">Remarks</th>

                            <th className="py-3 px-2 text-center">Amount Due</th>

                            <th className="py-3 px-2 text-center">Collected Amount</th>

                            <th className="py-3 px-2 text-center">Pending Collections</th>

                            <th className="py-3 px-2 text-center">To Collect</th>

                            <th className="py-3 px-2 w-10 text-center"></th>

                          </tr>

                        </thead>

                        <tbody className="divide-y divide-gray-50">

                          {collectionItems.map((item) => (

                            <tr

                              key={item.id}

                              className="hover:bg-gray-50/50 transition-colors"

                            >

                              <td className="py-2 px-2 text-center">

                                <span className="font-mono text-[11px] bg-gray-100 px-2 py-0.5 rounded text-gray-700">

                                  {item.salesItemId || '—'}

                                </span>

                              </td>

                              <td className="py-2 px-2 text-center">

                                <span className="font-mono text-[11px] bg-gray-100 px-2 py-0.5 rounded text-gray-700">

                                  {item.invoiceRef || '—'}

                                </span>

                              </td>

                              <td className="py-2 px-2 text-[12px] font-bold text-center text-gray-700 truncate" title={item.remarks}>

                                {item.remarks || '—'}

                              </td>

                              <td className="py-2 px-2 text-[12px] font-bold text-center text-gray-800 tabular-nums">

                                {fmt(item.gross || 0)}

                              </td>

                              <td className="py-2 px-2 text-[12px] font-bold text-center text-green-600 tabular-nums">

                                {fmt(item.paidAmount || 0)}

                              </td>

                              <td className="py-2 px-2 text-[12px] font-bold text-center text-orange-600 tabular-nums">

                                {fmt(item.pendingCollections || 0)}

                              </td>

                              <td className="py-2 px-2 text-center">

                                {!isViewMode && !isEditMode ? (

                                  <input

                                    type="number"

                                    min="0.01"

                                    step="0.01"

                                    max={item.gross - item.paidAmount}

                                    value={item.toPay || ''}

                                    onChange={(e) => {

                                      const value = parseFloat(e.target.value) || 0

                                      const remainingBalance = (item.gross || 0) - (item.paidAmount || 0)

                                      const maxValue = Math.max(0, remainingBalance)



                                      if (value > maxValue) {

                                        setToast({

                                          type: 'warning',

                                          message: `TO COLLECT cannot exceed remaining balance of ${fmt(maxValue)}`,

                                        })

                                        updateCollectionItem(item.id, 'toPay', maxValue)

                                      } else {

                                        updateCollectionItem(item.id, 'toPay', value)

                                      }

                                    }}

                                    className={`w-full px-2 py-1 text-right border rounded focus:outline-none focus:ring-2 text-xs ${item.toPay > (item.gross - item.paidAmount)

                                      ? 'border-red-500 focus:ring-red-500 bg-red-50'

                                      : 'border-gray-300 focus:ring-blue-500'

                                      }`}

                                    placeholder="0.00"

                                    title={`Maximum allowed: ${fmt(Math.max(0, item.gross - item.paidAmount))}`}

                                  />

                                ) : (

                                  <span className="font-bold text-gray-800 tabular-nums">

                                    {fmt(item.toPay || 0)}

                                  </span>

                                )}

                              </td>

                              <td className="py-2 px-1 text-center">

                                {!isViewMode && !isEditMode && (

                                  <button

                                    onClick={() => removeCollectionItem(item.id)}

                                    className="p-1 text-red-500 hover:bg-red-50 rounded transition-colors"

                                  >

                                    <Trash2 size={14} />

                                  </button>

                                )}

                              </td>

                            </tr>

                          ))}

                        </tbody>

                        <tfoot className="border-t-2 border-gray-200 bg-gray-50/80 font-black text-xs">
                          <tr>
                            {/* Spans ID, Doc Ref, and Remarks (3 columns) */}
                            <td
                              colSpan={3}
                              className="py-3 px-2 text-[13px] uppercase text-gray-900 text-left pl-4"
                            >
                              Totals
                            </td>

                            {/* AMOUNT DUE TOTAL */}
                            <td className="py-3 px-2 text-center tabular-nums text-gray-900">
                              {fmt(collectionItems.reduce((sum, item) => sum + (item.gross || 0), 0))}
                            </td>

                            {/* COLLECTED AMOUNT TOTAL */}
                            <td className="py-3 px-2 text-center tabular-nums text-green-600">
                              {fmt(collectionItems.reduce((sum, item) => sum + (item.paidAmount || 0), 0))}
                            </td>

                            {/* PENDING COLLECTIONS TOTAL */}
                            <td className="py-3 px-2 text-center tabular-nums text-orange-600">
                              {fmt(collectionItems.reduce((sum, item) => sum + (item.pendingCollections || 0), 0))}
                            </td>

                            {/* TO COLLECT TOTAL */}
                            <td className="py-3 px-2 text-center tabular-nums text-blue-600">
                              {fmt(collectionItems.reduce((sum, item) => sum + (item.toPay || 0), 0))}
                            </td>

                            {/* DELETE COLUMN SPACER */}
                            <td className="py-3 px-2" />
                          </tr>
                        </tfoot>

                      </table>

                    </div>

                    {!isViewMode && !isEditMode && (

                      <div className="p-4 bg-zinc-50 border-t border-zinc-200 flex items-center justify-between">

                        <button

                          onClick={() => setIsModalOpen(true)}

                          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-500 border-dashed text-xs font-bold rounded-lg text-red-600 bg-red-50 hover:bg-red-100 transition-colors"

                        >

                          <Plus size={12} /> Add Sales

                        </button>

                        <span className="text-xs text-zinc-500 font-medium">

                          {collectionItems.length}{' '}

                          {collectionItems.length === 1 ? 'item' : 'items'}

                        </span>

                      </div>

                    )}

                  </>

                )}

              </section>



              {/* 2. JOURNAL ENTRIES */}

              <section className={`bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden ${postedLock ? 'posted-lock-zone' : ''}`}>

                <div className="px-4 py-2.5 bg-zinc-900 text-white flex items-center justify-between">

                  <div className="flex items-center gap-2.5">

                    <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center font-semibold text-sm">

                      <Layers size={14} />

                    </div>

                    <div className="flex items-center gap-2">

                      <h2 className="text-base font-bold tracking-tight">

                        Journal Entries

                      </h2>

                      <span

                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-zinc-800 text-zinc-100 border border-zinc-700`}

                      >

                        {isBalanced ? 'Balanced' : 'Unbalanced'}

                      </span>

                    </div>

                  </div>

                  <button

                    onClick={() =>

                      setIsJournalEntriesCollapsed(!isJournalEntriesCollapsed)

                    }

                    className="text-white bg-red-600 hover:bg-red-700 p-2 rounded-lg transition-colors"

                    title={isJournalEntriesCollapsed ? 'Expand' : 'Collapse'}

                  >

                    {isJournalEntriesCollapsed ? (

                      <ChevronDown size={16} />

                    ) : (

                      <ChevronUp size={16} />

                    )}

                  </button>

                </div>



                {!isJournalEntriesCollapsed && (

                  <div className="">

                    <div className="overflow-x-auto">

                      <table

                        className="w-full text-left text-xs"

                        style={{ tableLayout: 'fixed', minWidth: 600 }}

                      >
                        <colgroup><col style={{ width: '35%' }} /><col style={{ width: '18%' }} /><col style={{ width: '18%' }} /><col style={{ width: '22%' }} /><col style={{ width: '6%' }} /></colgroup>
                        <thead className="bg-zinc-100 border-b border-zinc-200 uppercase font-bold text-zinc-600 tracking-wider">

                          <tr>

                            <th className="py-2.5 px-3 text-center">

                              Chart of Account

                            </th>

                            <th className="py-2.5 px-3 text-center w-32">

                              Debit (₱)

                            </th>

                            <th className="py-2.5 px-3 text-center w-32">

                              Credit (₱)

                            </th>

                            <th className="py-2.5 px-3 text-center">

                              Responsibility Center

                            </th>

                            <th className="py-2.5 px-3 w-10 text-center"></th>

                          </tr>

                        </thead>

                        <tbody className="divide-y divide-gray-50">

                          {journalEntries.length === 0 ? (

                            <tr>

                              <td

                                colSpan={5}

                                className="py-6 text-[12px] text-gray-400 text-center"

                              >

                                Journal entries auto-generate once items are added

                                and mode of payment is selected.

                              </td>

                            </tr>

                          ) : (

                            journalEntries.map((entry) => (

                              <tr key={entry.id}>

                                <td className="py-1.5 px-1">

                                  <SearchableDropdown

                                    disabled={isViewMode}

                                    placeholder="Search account..."

                                    value={entry.accountSearch}

                                    onChange={(v) =>

                                      updateJournalEntry(

                                        entry.id,

                                        'accountSearch',

                                        v,

                                      )

                                    }

                                    onSelect={(opt) => {

                                      updateJournalEntry(

                                        entry.id,

                                        'account',

                                        opt.value,

                                      )

                                      updateJournalEntry(

                                        entry.id,

                                        'accountSearch',

                                        opt.label,

                                      )

                                    }}

                                    options={coaOptions}

                                    inputClassName={`${tableInput} ${isViewMode ? 'bg-transparent text-black cursor-not-allowed' : ''}`}

                                    emptyText="No accounts found"

                                  />

                                </td>

                                <td className="py-1.5 px-1">

                                  <input

                                    disabled={isViewMode || !entry.isManual}

                                    className={`${tableInput + ' font-black'} ${isViewMode || !entry.isManual ? 'bg-transparent text-black cursor-not-allowed' : ''}`}

                                    placeholder="0.00"

                                    type="text"

                                    inputMode="decimal"

                                    value={formatPriceDisplay(entry.debit ?? '')}

                                    onChange={(e) => {

                                      updateJournalEntry(

                                        entry.id,

                                        'debit',

                                        parsePriceInput(e.target.value),

                                      )

                                    }}

                                    readOnly={!entry.isManual}

                                  />

                                </td>

                                <td className="py-1.5 px-1">

                                  <input

                                    disabled={isViewMode || !entry.isManual}

                                    className={`${tableInput + ' font-black text-red-600'} ${isViewMode || !entry.isManual ? 'bg-transparent text-black cursor-not-allowed' : ''}`}

                                    placeholder="0.00"

                                    type="text"

                                    inputMode="decimal"

                                    value={formatPriceDisplay(entry.credit ?? '')}

                                    onChange={(e) => {

                                      updateJournalEntry(

                                        entry.id,

                                        'credit',

                                        parsePriceInput(e.target.value),

                                      )

                                    }}

                                    readOnly={!entry.isManual}

                                  />

                                </td>

                                <td className="py-1.5 px-1">

                                  <SearchableDropdown

                                    disabled={isViewMode}

                                    placeholder="Select"

                                    value={entry.center}

                                    onChange={(v) =>

                                      updateJournalEntry(entry.id, 'center', v)

                                    }

                                    onSelect={(opt) =>

                                      updateJournalEntry(

                                        entry.id,

                                        'center',

                                        opt.value,

                                      )

                                    }

                                    options={responsibilityCenterOptions}

                                    inputClassName={`${tableInput} ${isViewMode ? 'bg-transparent text-black cursor-not-allowed' : ''}`}

                                    emptyText={

                                      responsibilityCentersError ||

                                      'No responsibility centers found'

                                    }

                                  />

                                </td>

                                <td className="py-1.5 text-center">

                                  {!isViewMode && entry.isManual ? (

                                    <button

                                      className="p-1 text-red-600 hover:bg-red-50 rounded"

                                      onClick={() => removeJournalEntry(entry.id)}

                                    >

                                      <Trash2 size={14} className="mx-auto" />

                                    </button>

                                  ) : (

                                    <span className="text-gray-300 text-[10px] italic">

                                      {isViewMode ? '' : 'Auto'}

                                    </span>

                                  )}

                                </td>

                              </tr>

                            ))

                          )}

                        </tbody>

                        <tfoot className="bg-slate-50 font-semibold text-slate-900 border-t border-slate-200">

                          <tr>

                            <td className="py-2.5 px-3 text-center text-xs font-bold">

                              Total Ledger Balance:

                            </td>

                            <td className="py-2.5 px-3 text-center font-mono text-emerald-700 text-xs font-bold">

                              {fmt(totalDebit)}

                            </td>

                            <td className="py-2.5 px-3 text-center font-mono text-emerald-700 text-xs font-bold">

                              {fmt(totalCredit)}

                            </td>

                            <td />

                            <td />

                          </tr>

                        </tfoot>

                      </table>

                    </div>

                    {!isViewMode && (

                      <div className="p-4 bg-zinc-50 border-t border-zinc-200 flex items-center justify-between">

                        <button

                          onClick={addJournalEntry}

                          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-500 border-dashed text-xs font-bold rounded-lg text-red-600 bg-red-50 hover:bg-red-100 transition-colors"

                        >

                          <Plus size={12} /> Add Ledger Row

                        </button>

                        <span className="text-xs text-zinc-500 font-medium">

                          {journalEntries.length}{' '}

                          {journalEntries.length === 1 ? 'entry' : 'entries'}

                        </span>

                      </div>

                    )}

                  </div>

                )}

              </section>



              {/* 3. ATTACHMENTS & REMARKS */}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                {/* Attachments Card */}

                <section className="bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden">

                  <div className="px-4 py-2.5 bg-zinc-900 text-white flex items-center justify-between">

                    <div className="flex items-center gap-2">

                      <Paperclip className="text-red-500" size={16} />

                      <h2 className="text-sm font-bold tracking-tight">

                        Attachments

                      </h2>

                    </div>

                    <span className="text-xs text-zinc-400 font-medium">

                      {attachments.length}{' '}

                      {attachments.length === 1 ? 'File' : 'Files'}

                    </span>

                  </div>

                  <div className="p-4">

                    <div className="overflow-x-auto custom-table-scroller">

                      <table

                        className="w-full text-center"

                        style={{ tableLayout: 'fixed', minWidth: 600 }}

                      >
                        <colgroup><col style={{ width: '25%' }} /><col style={{ width: '25%' }} /><col style={{ width: '25%' }} /><col style={{ width: '15%' }} /><col style={{ width: '10%' }} /></colgroup>
                        <thead>

                          <tr className="border-b border-gray-100">

                            {['File Name', 'File', 'Remarks', 'Uploaded By', ''].map(

                              (h, i) => (

                                <th

                                  key={i}

                                  className="pb-3 text-[12px] font-black uppercase text-gray-900 tracking-tighter text-center px-1"

                                >

                                  {h}

                                </th>

                              ),

                            )}

                          </tr>

                        </thead>

                        <tbody className="divide-y divide-gray-50">
                          {attachmentsLoading ? (
                            <tr>
                              <td colSpan="5" className="py-8">
                                <div className="flex flex-col items-center justify-center gap-2">
                                  <div className="w-6 h-6 border-2 border-red-500 border-t-transparent rounded-full animate-spin"></div>
                                  <span className="text-xs text-gray-500 font-medium">Loading attachments...</span>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            attachments.map((file) => (

                            <tr key={file.id}>

                              <td className="py-2 px-1">

                                <input

                                  disabled={isViewMode}

                                  className={`${tableInput} ${isViewMode ? 'bg-transparent text-black cursor-not-allowed' : ''}`}

                                  placeholder="e.g. OR_Scan"

                                  value={file.fileName}

                                  onChange={(e) =>

                                    updateAttachment(

                                      file.id,

                                      'fileName',

                                      e.target.value,

                                    )

                                  }

                                />

                              </td>

                              <td className="py-2 px-1">

                                {isViewMode ? (

                                  <div

                                    className={`${tableInput} text-black cursor-not-allowed flex items-center justify-center`}

                                  >

                                    {file.file &&

                                      typeof file.file === 'string' &&

                                      file.file.startsWith('data:image/') ? (

                                      <img

                                        src={file.file}

                                        alt={file.fileName || 'Attachment'}

                                        className="max-h-16 max-w-full object-contain cursor-pointer hover:scale-105 transition-transform"

                                        onClick={() =>

                                          setImageModal({

                                            isOpen: true,

                                            imageSrc: file.file,

                                          })

                                        }

                                        title="Click to view full size"
                                      />
                                    ) : file.file &&

                                      typeof file.file === 'string' ? (

                                      <div className="flex flex-col items-center">
                                        <span
                                          className="text-blue-600 text-[11px] font-bold cursor-pointer hover:underline break-all text-center leading-tight"
                                          onClick={() => openDataUrl(file.file, file.fileName || 'attachment')}
                                          title="Click to open file"
                                        >
                                          {file.fileName || 'Unnamed file'}
                                        </span>
                                        <span className="text-[8px] text-gray-500">
                                          {Math.round(file.file.length / 1024)}KB
                                        </span>
                                      </div>

                                    ) : file.file ? (

                                      <span className="text-orange-600 text-[11px] font-bold">

                                        Invalid file data

                                      </span>

                                    ) : (

                                      <span className="text-gray-400 text-[11px] italic">

                                        No file

                                      </span>

                                    )}

                                  </div>

                                ) : (

                                  <input

                                    type="file"

                                    className="text-[11px] font-bold text-gray-400 file:mr-2 file:py-1 file:px-3 file:rounded-full file:border-0 file:text-[10px] file:font-black file:bg-black file:text-white cursor-pointer w-full"

                                    onChange={(e) =>

                                      handleFileChange(file.id, e.target.files[0])

                                    }

                                  />

                                )}

                              </td>

                              <td className="py-2 px-1">

                                <input

                                  disabled={isViewMode}

                                  className={`${tableInput} ${isViewMode ? 'bg-transparent text-black cursor-not-allowed' : ''}`}

                                  placeholder="Add note..."

                                  value={file.remarks}

                                  onChange={(e) =>

                                    updateAttachment(

                                      file.id,

                                      'remarks',

                                      e.target.value,

                                    )

                                  }

                                />

                              </td>

                              <td className="py-2 px-1 text-[12px] font-bold text-gray-600 italic">

                                {file.uploadedBy}

                              </td>

                              <td className="py-2 text-center">

                                {!isViewMode && (

                                  <button

                                    onClick={() => removeAttachment(file.id)}

                                    className="p-1 text-red-600 hover:bg-red-50 rounded"

                                  >

                                    <Trash2 size={14} />

                                  </button>

                                )}

                              </td>

                            </tr>

                          ))
                          )}

                        </tbody>

                      </table>

                    </div>

                    {!isViewMode && (

                      <>

                        <input

                          ref={fileInputRef}

                          type="file"

                          className="hidden"

                          onChange={handleFileInputChange}

                        />

                        <button

                          onClick={handleAddAttachmentClick}

                          className="mt-2 py-1.5 border-2 border-dashed rounded-lg w-full text-[12px] font-black uppercase border-slate-300 text-slate-600 transition-all duration-300 hover:bg-slate-50 hover:border-slate-400 flex items-center justify-center gap-1"

                        >

                          <Plus size={15} /> Add File

                        </button>

                      </>

                    )}

                  </div>

                </section>



                {/* Remarks Card */}

                <section className="bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden">

                  <div className="px-4 py-2.5 bg-zinc-900 text-white flex items-center justify-between">

                    <div className="flex items-center gap-2">

                      <FileText className="text-red-500" size={16} />

                      <h2 className="text-sm font-bold tracking-tight">

                        Remarks & Internal Notes

                      </h2>

                    </div>

                  </div>

                  <div className="p-4">

                    <textarea

                      disabled={isViewMode}

                      rows={4}

                      placeholder="Enter justification, payment reference notes, or internal instructions here..."

                      value={remarks}

                      onChange={(e) => setRemarks(e.target.value)}

                      className={`w-full border border-slate-200 rounded-lg p-2.5 text-xs text-slate-800 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none ${isViewMode ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''}`}

                    />

                  </div>

                </section>

              </div>

            </motion.div>

          </main>

        </div>

      </div>



      {/* ── SALES INVOICE MODAL ── */}

      <RightSideModal

        isOpen={isModalOpen}

        onClose={() => setIsModalOpen(false)}

        title="Select Sales Invoices"

        size="3xl"

      >

        <div className="space-y-4">

          <p className="text-[12px] text-gray-500 font-semibold">

            Select outstanding sales invoices to collect. Their line items will be

            fetched and amounts auto-computed (Discounted + VAT − WHT).

          </p>



          {salesDataLoading ? (

            <div className="p-8 bg-gray-50 rounded-xl border border-gray-200 text-center">

              <p className="text-[12px] text-gray-400 font-bold animate-pulse">

                Loading sales invoices…

              </p>

            </div>

          ) : salesDataError ? (

            <div className="p-4 bg-red-50 rounded-xl border border-red-200 text-center">

              <p className="text-[12px] text-red-600 font-bold">{salesDataError}</p>

            </div>

          ) : salesData.length === 0 ? (

            <div className="p-8 bg-gray-50 rounded-xl border border-gray-200 text-center">

              <p className="text-[12px] text-gray-400 font-bold">

                No outstanding sales invoices found.

              </p>

            </div>

          ) : (

            <div className="overflow-hidden border border-gray-200 rounded-xl">

              <div className="max-h-[440px] overflow-y-auto custom-table-scroller">

                <table className="w-full" style={{ tableLayout: 'fixed' }}>
                  <colgroup><col style={{ width: '5%' }} /><col style={{ width: '40%' }} /><col style={{ width: '18%' }} /><col style={{ width: '13%' }} /><col style={{ width: '16%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /></colgroup>
                  <thead className="bg-black sticky top-0 z-10">

                    <tr>

                      {[

                        '',

                        'Customer',

                        'Doc Ref',

                        'Terms',

                        'Date Due',

                        'Amount Due',

                        'Status',

                      ].map((h, i) => (

                        <th

                          key={i}

                          className="px-4 py-3 text-center text-[11px] font-black uppercase text-white tracking-wider border-b-2 border-red-600"

                        >

                          {h}

                        </th>

                      ))}

                    </tr>

                  </thead>

                  <tbody className="divide-y divide-gray-100 bg-white">

                    {salesData.map((sale, idx) => {

                      const isChecked = selectedSales.includes(sale.id)

                      return (

                        <tr

                          key={sale.id}

                          onClick={() => toggleSalesSelection(sale.id)}

                          className={`cursor-pointer transition-colors ${isChecked ? 'bg-red-50' : idx % 2 === 0 ? 'bg-white hover:bg-gray-50' : 'bg-gray-50/40 hover:bg-gray-100'}`}

                        >

                          <td

                            className="px-4 py-3"

                            onClick={(e) => e.stopPropagation()}

                          >

                            <div className="flex justify-center">

                              <input

                                type="checkbox"

                                checked={isChecked}

                                onChange={() => toggleSalesSelection(sale.id)}

                                className="h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"

                              />

                            </div>

                          </td>

                          <td

                            className="px-4 py-3 text-center text-[12px] font-bold text-gray-900 truncate"

                            title={sale.customer}

                          >

                            {sale.customer || '—'}

                          </td>

                          <td className="px-4 py-3 text-center text-[11px] font-mono font-bold text-gray-700">

                            {sale.doc_ref || '—'}

                          </td>

                          <td className="px-4 py-3 text-center text-[11px] font-bold text-gray-500 uppercase">

                            {sale.terms || '—'}

                          </td>

                          <td className="px-4 py-3 text-center text-[11px] font-mono text-gray-600">

                            {sale.date_due || '—'}

                          </td>

                          <td className="px-4 py-3 text-center text-[12px] font-black tabular-nums text-gray-900">

                            {parseFloat(sale.amount_due || 0).toLocaleString(

                              'en-PH',

                              { minimumFractionDigits: 2 },

                            )}

                          </td>

                          <td className="px-4 py-3 text-center">

                            <span

                              className={`inline-flex items-center px-2.5 py-0.5 text-[10px] font-black rounded-full border ${sale.status === 'COLLECTED'

                                ? 'bg-green-50 text-green-700 border-green-200'

                                : sale.status === 'PARTIALLY COLLECTED'

                                  ? 'bg-yellow-50 text-yellow-700 border-yellow-200'

                                  : sale.status === 'NOT COLLECTED'

                                    ? 'bg-red-50 text-red-700 border-red-200'

                                    : 'bg-gray-50 text-gray-600 border-gray-200'

                                }`}

                            >

                              {sale.status || 'UNKNOWN'}

                            </span>

                          </td>

                        </tr>

                      )

                    })}

                  </tbody>

                </table>

              </div>

            </div>

          )}



          {selectedSales.length > 0 && (

            <div className="px-3 py-2 bg-red-50 border border-red-100 rounded-lg text-center">

              <p className="text-[11px] font-black text-red-600 uppercase tracking-wide">

                {selectedSales.length} invoice{selectedSales.length > 1 ? 's' : ''}{' '}

                selected

              </p>

            </div>

          )}



          <div className="flex justify-end gap-3 pt-2">

            <button

              onClick={() => {

                setIsModalOpen(false)

                setSelectedSales([])

              }}

              className="px-4 py-2 bg-gray-100 text-gray-600 text-[12px] font-black rounded-lg hover:bg-gray-200 transition-colors uppercase"

            >

              Cancel

            </button>

            <button

              onClick={handleAddSelectedSales}

              disabled={selectedSales.length === 0}

              className={`px-6 py-2 text-[12px] font-black rounded-lg uppercase tracking-wider transition-colors ${selectedSales.length === 0

                ? 'bg-gray-200 text-gray-400 cursor-not-allowed'

                : 'bg-red-600 text-white hover:bg-red-700 shadow-md shadow-red-200'

                }`}

            >

              Add {selectedSales.length > 0 ? `(${selectedSales.length})` : ''}{' '}

              Selected

            </button>

          </div>

        </div>

      </RightSideModal>



      {/* --- IMAGE MODAL --- */}

      {imageModal.isOpen && (

        <div

          className="fixed inset-0 z-[100] flex items-center justify-center p-8 bg-black/90 backdrop-blur-sm animate-in fade-in duration-300"

          onClick={() => setImageModal({ isOpen: false, imageSrc: '' })}

        >

          <button

            onClick={(e) => {

              e.stopPropagation()

              setImageModal({ isOpen: false, imageSrc: '' })

            }}

            className="absolute top-6 right-6 text-white hover:text-red-500 transition-colors"

          >

            <ArrowLeft size={32} />

          </button>

          <img

            src={imageModal.imageSrc}

            alt="Preview"

            className="max-w-full max-h-full rounded-2xl shadow-2xl border-4 border-white/10 p-2 scale-in animate-in zoom-in-95 duration-300"

            onClick={(e) => e.stopPropagation()}

          />

        </div>

      )}

    </div>

  )

}



// ─────────────────────────────────────────────────────────────────────────────

// Sub-components

// ─────────────────────────────────────────────────────────────────────────────

function TableSection({ title, icon, children, defaultCollapsed = false }) {

  const [isCollapsed, setIsCollapsed] = useState(defaultCollapsed)



  return (

    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">

      <div className="flex items-center justify-between p-4 pb-2">

        <div className="flex items-center gap-2">

          <div className="p-1.5 bg-red-50 text-red-600 rounded-lg">{icon}</div>

          <h2 className="text-[15px] font-black uppercase tracking-[1px] text-black">

            {title}

          </h2>

        </div>

        <button

          onClick={() => setIsCollapsed(!isCollapsed)}

          className="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-lg transition-colors"

        >

          {isCollapsed ? (

            <>

              <Plus size={16} />

              <span className="text-[11px] font-black uppercase">Show</span>

            </>

          ) : (

            <>

              <Minus size={16} />

              <span className="text-[11px] font-black uppercase">Hide</span>

            </>

          )}

        </button>

      </div>



      {!isCollapsed && <div className="px-4 pb-4">{children}</div>}

    </div>

  )

}



function SDivider() {

  return <div className="h-[1px] w-full bg-gray-400" />

}



const SummaryRow = ({

  label,

  value,

  badge,

  badgeColor = 'text-zinc-400',

  valuePrefix = '',

  textColor = 'text-zinc-900',

  containerClassName = 'py-1 border-b border-zinc-500',

  isNested = false,

}) => {

  const strVal = String(value || '')



  const getValueFontSize = (len) => {

    if (len > 24) return 'text-xs'

    if (len > 18) return 'text-sm'

    return 'text-sm sm:text-base'

  }



  return (

    <div

      className={`flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 w-full min-w-0 ${containerClassName}`}

    >

      {/* Label & Badge */}

      <div className="flex items-center gap-1 min-w-max">

        <span

          className={`font-bold text-zinc-800 ${isNested ? 'text-xs' : 'text-sm'}`}

        >

          {label}

        </span>

        {badge && <span className={`text-xs font-bold ${badgeColor}`}>{badge}</span>}

      </div>



      {/* Value */}

      <div className="flex-1 flex justify-end min-w-max text-right">

        <span

          className={`font-extrabold font-mono tracking-tight whitespace-nowrap ml-auto ${textColor} ${getValueFontSize(

            strVal.length,

          )}`}

        >

          {valuePrefix && <span className="mr-0.5">{valuePrefix}</span>}

          <span className="text-emerald-600 font-extrabold mr-1">₱</span>

          <span>{strVal}</span>

        </span>

      </div>

    </div>

  )

}



const TotalHeroAmount = ({ value, fmt }) => {

  const formattedVal = fmt(value)

  const len = String(formattedVal || '').length



  const getHeroFontSize = (charCount) => {

    if (charCount > 25) return 'text-sm'

    if (charCount > 18) return 'text-base'

    if (charCount > 12) return 'text-xl'

    return 'text-2xl'

  }



  return (

    <div

      className={`font-black font-mono text-white tracking-tight drop-shadow-sm text-right whitespace-nowrap overflow-hidden transition-all duration-150 ${getHeroFontSize(

        len,

      )}`}

    >

      <span className="text-emerald-300 mr-1">₱</span>

      <span>{formattedVal}</span>

    </div>

  )

}



function SidebarInput({

  label,

  placeholder,

  type = 'text',

  required,

  value,

  onChange,

  disabled = false,

}) {

  return (

    <div className="space-y-1">

      <label className="text-[11px] font-black uppercase text-gray-400 block">

        {label}

        {required && <span className="text-red-600 ml-1">*</span>}

      </label>

      <input

        type={type}

        placeholder={placeholder}

        value={value}

        onChange={onChange}

        disabled={disabled}

        className={`w-full px-3 py-1.5 rounded-lg text-[12px] font-bold outline-none transition-all ${disabled

          ? 'bg-gray-100 border border-gray-300 text-black cursor-not-allowed'

          : 'bg-gray-50 border border-gray-200 text-black focus:ring-1 focus:ring-red-500'

          }`}

      />

    </div>

  )

}

