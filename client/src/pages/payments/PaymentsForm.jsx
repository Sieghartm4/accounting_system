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

// Signature of everything that feeds the auto-generated journal entries. It is
// used to tell a real user edit apart from the initial form hydration so that
// loading an existing document never regenerates (and therefore rewrites) the
// stored journal rows.
const buildPaymentJournalGenerationSignature = (
  items,
  modeOfPayment = '',
  bankName = '',
) =>
  JSON.stringify({
    mode: modeOfPayment,
    bank: bankName,
    items: (items || []).map((item) => [
      item.id ?? null,
      item.purchaseItemId ?? '',
      item.invoiceRef ?? '',
      item.description ?? '',
      item.responsibilityCenter ?? '',
      item.gross ?? '',
      item.paidAmount ?? '',
      item.pendingPayments ?? '',
      item.discAmt ?? '',
      item.vatAmt ?? '',
      item.vatType ?? '',
      item.whtAmount ?? '',
      item.amount ?? '',
      item.isOther ?? false,
    ]),
  })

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
// SUMMARY — derived entirely from pre-computed item fields for partial payments
// ─────────────────────────────────────────────────────────────────────────────
function computeSummary(items) {
  return items.reduce(
    (acc, item) => ({
      totalGross: acc.totalGross + (item.gross || 0),
      totalPaid: acc.totalPaid + (item.paidAmount || 0),
      totalPending: acc.totalPending + (item.pendingPayments || 0),
      totalCashCollected: acc.totalCashCollected + (item.amount || 0),
    }),
    {
      totalGross: 0,
      totalPaid: 0,
      totalPending: 0,
      totalCashCollected: 0,
    },
  )
}

const fmt = (n = 0) =>
  Number(n).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

// Format price for display (adds commas to integers, allows unlimited decimals)
const formatPriceDisplay = (value) => {
  if (value === '' || value === null || value === undefined) return ''

  const stringValue = String(value)
  const parts = stringValue.split('.')
  const integerPart = parts[0]
  const decimalPart = parts.length > 1 ? parts[1] : null

  let formattedInteger = ''
  if (integerPart) {
    formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  }

  if (decimalPart !== null) {
    return `${formattedInteger}.${decimalPart}`
  }

  return formattedInteger
}

const parsePriceInput = (input) => {
  if (input === '' || input === null || input === undefined) return ''

  let cleaned = String(input).replace(/[^0-9.]/g, '')
  const parts = cleaned.split('.')
  if (parts.length > 2) {
    cleaned = parts[0] + '.' + parts.slice(1).join('')
  }
  return cleaned
}

// ─────────────────────────────────────────────────────────────────────────────
// Drag to scroll hook
// ─────────────────────────────────────────────────────────────────────────────
function useDragToScroll() {
  const ref = useRef(null)
  useEffect(() => {
    const elem = ref.current
    if (!elem) return
    let isDown = false,
      startX,
      scrollLeft
    const handleMouseDown = (e) => {
      isDown = true
      elem.style.cursor = 'grabbing'
      startX = e.pageX - elem.offsetLeft
      scrollLeft = elem.scrollLeft
    }
    const handleMouseLeave = () => {
      isDown = false
      elem.style.cursor = 'grab'
    }
    const handleMouseUp = () => {
      isDown = false
      elem.style.cursor = 'grab'
    }
    const handleMouseMove = (e) => {
      if (!isDown) return
      e.preventDefault()
      const x = e.pageX - elem.offsetLeft
      const walk = (x - startX) * 1.5
      elem.scrollLeft = scrollLeft - walk
    }
    elem.addEventListener('mousedown', handleMouseDown)
    elem.addEventListener('mouseleave', handleMouseLeave)
    elem.addEventListener('mouseup', handleMouseUp)
    elem.addEventListener('mousemove', handleMouseMove)
    return () => {
      elem.removeEventListener('mousedown', handleMouseDown)
      elem.removeEventListener('mouseleave', handleMouseLeave)
      elem.removeEventListener('mouseup', handleMouseUp)
      elem.removeEventListener('mousemove', handleMouseMove)
    }
  }, [])
  return ref
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────────────────
export default function PaymentsForm({
  onBack,
  onSuccess,
  isViewMode = false,
  isEditMode = false,
  isPostedLocked = false,
  paymentData = null,
  preSelectedPurchases = null, // New prop for auto-filling from To Be Paid
  preSelectedPurchaseItems = null, // Fetched purchase items for the selected purchases
}) {
  const postedLock = isPostedLocked && !isViewMode
  // ── Payment items ──────────────────────────────────────────────────────
  // Each item shape (what lives in state):
  // {
  //   id                 : React key (frontend only)
  //   purchaseItemId     : pi_id from purchase_items → ci_purchase_id (STORED)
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
  const [paymentItems, setPaymentItems] = useState([])
  const [journalEntries, setJournalEntries] = useState([])
  const lastJournalGenerationRef = useRef(null)
  const pendingJournalHydrationRef = useRef(null)
  const journalHydrationSettledRef = useRef(true)
  const idempotencyKeyRef = useRef(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submittingRef = useRef(false)

  // ── Remote data ──────────────────────────────────────────────────────────
  const [vendors, setVendors] = useState([])
  const [vendorLoading, setVendorLoading] = useState(false)
  const [vendorError, setVendorError] = useState('')
  const [selectedVendor, setSelectedVendor] = useState('')
  const [vendorSearch, setVendorSearch] = useState('')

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

  const [isPaymentItemsCollapsed, setIsPaymentItemsCollapsed] = useState(false)
  const [isJournalEntriesCollapsed, setIsJournalEntriesCollapsed] = useState(false)
  const [isBasicDetailsCollapsed, setIsBasicDetailsCollapsed] = useState(false)

  // ── Payment / header fields ───────────────────────────────────────────────
  const [modeOfPayment, setModeOfPayment] = useState('')
  const [modeSearch, setModeSearch] = useState('')
  const [bankName, setBankName] = useState('')
  const [checkNumber, setCheckNumber] = useState('')
  const [paymentDate, setPaymentDate] = useState('')
  const [documentReference, setDocumentReference] = useState('')
  const [createdBy, setCreatedBy] = useState('')
  const [remarks, setRemarks] = useState('')

  const [attachments, setAttachments] = useState([])
  const [attachmentsLoading, setAttachmentsLoading] = useState(false)

  const fileInputRef = useRef(null)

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

  // ── Vendor modal ──────────────────────────────────────────────────────────────
  const [isVendorModalOpen, setIsVendorModalOpen] = useState(false)
  const [vendorCreateLoading, setVendorCreateLoading] = useState(false)
  const [vendorForm, setVendorForm] = useState({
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

  // ── Purchase invoice modal ───────────────────────────────────────────────────
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [purchaseData, setPurchaseData] = useState([])
  const [purchaseDataLoading, setPurchaseDataLoading] = useState(false)
  const [purchaseDataError, setPurchaseDataError] = useState('')
  const [selectedPurchases, setSelectedPurchases] = useState([])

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
  const vendorOptions = vendors.map((v) => ({
    label: v.name || v.vendor_name,
    sublabel: v.code,
    value: v.id,
  }))

  // ── Fetchers ──────────────────────────────────────────────────────────────
  const fetchVendors = async () => {
    try {
      setVendorLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.vendors(), {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
      const result = await res.json()
      if (result.success) setVendors(result.data)
      else setVendorError(result.message || 'Failed to fetch vendors')
    } catch (err) {
      setVendorError(err.message)
    } finally {
      setVendorLoading(false)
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

  const createVendor = async ({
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
      setVendorCreateLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(API.vendors(), {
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
        throw new Error(result.message || 'Failed to create vendor')
      }
      await fetchVendors()
      return { success: true, data: result.data }
    } catch (err) {
      return { success: false, message: err.message }
    } finally {
      setVendorCreateLoading(false)
    }
  }

  const openVendorModal = () => {
    setVendorForm({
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
    setIsVendorModalOpen(true)
  }

  const closeVendorModal = () => {
    setIsVendorModalOpen(false)
    setVendorForm({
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

  const handleVendorFormSubmit = async (e) => {
    e.preventDefault()
    const payload = {
      ...vendorForm,
      tin: vendorForm.tin?.replace(/\D/g, '').slice(0, 14),
      contact: vendorForm.contact?.slice(0, 15),
    }
    const result = await createVendor(payload)
    if (result.success) {
      // Auto-select the newly created vendor
      const newVendor = result.data
      setSelectedVendor(newVendor.id)
      setVendorSearch(newVendor.name || newVendor.vendor_name)
      setToast({
        type: 'success',
        message: `Vendor "${vendorForm.name}" created successfully!`,
      })
      closeVendorModal()
    } else {
      setToast({
        type: 'error',
        message: result.message || 'Failed to create vendor',
      })
    }
  }

  const fetchPurchaseData = async () => {
    try {
      setPurchaseDataLoading(true)
      setPurchaseDataError('')
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')
      const res = await fetch(
        `${API.paymentsPurchasePayment()}/`,
        {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
      )
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
      const result = await res.json()
      if (result.success) setPurchaseData(result.data || [])
      else setPurchaseDataError(result.message || 'Failed to fetch purchase data')
    } catch (err) {
      setPurchaseDataError(err.message)
    } finally {
      setPurchaseDataLoading(false)
    }
  }

  useEffect(() => {
    fetchVendors()
    fetchChartsOfAccounts()
  }, [])
  useEffect(() => {
    if (isModalOpen) {
      fetchPurchaseData()
      setSelectedPurchases([])
    }
  }, [isModalOpen])

  // Lazy-load attachments with file data
  const fetchPaymentAttachments = useCallback(async (paymentId) => {
    if (!paymentId) return

    try {
      setAttachmentsLoading(true)
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')

      const response = await fetch(API.paymentsAttachmentsById(paymentId), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      })

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`)

      const result = await response.json()
      if (!result.success) throw new Error(result.message || 'Failed to fetch attachments')

      const attachmentsWithFiles = result.data.map((att) => ({
        id: att.id,
        fileName: att.name || '',
        file: att.file || null,
        remarks: att.remarks || '',
        uploadedBy: att.uploaded_by || 'Current User',
        date: att.uploaded_date || new Date().toLocaleDateString(),
      }))

      setAttachments(attachmentsWithFiles)
    } catch (err) {
      console.error('Error fetching payment attachments:', err)
      setToast({
        type: 'error',
        message: err.message || 'Failed to load attachments',
      })
    } finally {
      setAttachmentsLoading(false)
    }
  }, [setToast])

  // Auto-fill form from preSelectedPurchases (To Be Paid feature)
  useEffect(() => {
    if (
      preSelectedPurchases &&
      preSelectedPurchases.length > 0 &&
      !isViewMode &&
      !isEditMode &&
      vendors.length > 0
    ) {

      // Set vendor from first purchase - find matching vendor by name to get ID
      const firstPurchase = preSelectedPurchases[0]
      const vendorName = firstPurchase.vendor_name || firstPurchase.vendor || ''
      const vendorId = firstPurchase.vendor_id || ''

      const matchingVendor = vendors.find(
        (v) => v.name === vendorName || v.id === vendorId,
      )
      if (matchingVendor) {
        setSelectedVendor(matchingVendor.id)
        setVendorSearch(matchingVendor.name)
      } else {
        // If no matching vendor found, select the first available vendor
        if (vendors.length > 0) {
          setSelectedVendor(vendors[0].id)
          setVendorSearch(vendors[0].name)
        }
      }

      // Use fetched purchase data if available, otherwise create placeholder items
      if (preSelectedPurchaseItems && preSelectedPurchaseItems.length > 0) {

        const items = preSelectedPurchaseItems.map((item, index) => {

          const totalDue = parseFloat(item.amount_due) || 0
          const paidAmount = parseFloat(item.paid_amount) || 0
          const pendingPayments = parseFloat(item.pending_payments) || 0
          const remainingBalance = totalDue - paidAmount - pendingPayments

          return {
            id: `auto-${index}`,
            purchaseItemId: item.id, // Purchase ID
            vendor: item.vendor || '',
            invoiceRef: item.document_reference || '',
            terms: item.terms || '',
            dateDelivered: item.date_delivered || '',
            dateDue: item.date_due || '',
            remarks: item.remarks || '',
            gross: totalDue, // Total amount due
            paidAmount: paidAmount, // Amount already paid
            pendingPayments: pendingPayments, // Pending payments not yet approved
            discAmt: 0,
            vatAmt: 0,
            whtAmount: 0,
            amount: remainingBalance, // Default to remaining balance
            isOther: false,
          }
        })
        setPaymentItems(items)
      } else {
        // Fallback to placeholder items
        const items = preSelectedPurchases.map((purchase, index) => ({
          id: `auto-${index}`,
          purchaseItemId: purchase.id,
          invoiceRef:
            purchase.doc_ref ||
            purchase.document_reference ||
            purchase.purchase_number ||
            '',
          description: purchase.description || '',
          responsibilityCenter: '',
          gross:
            parseFloat(purchase.amount_due) || parseFloat(purchase.total_amount) || parseFloat(purchase.amount) || 0,
          paidAmount: parseFloat(purchase.paid_amount) || 0,
          pendingPayments: parseFloat(purchase.pending_payments) || 0,
          discAmt: 0,
          vatAmt: 0,
          whtAmount: 0,
          amount:
            parseFloat(purchase.amount_due) || parseFloat(purchase.total_amount) || parseFloat(purchase.amount) || 0,
          isOther: false,
        }))
        setPaymentItems(items)
      }
    }
  }, [
    preSelectedPurchases,
    preSelectedPurchaseItems,
    isViewMode,
    isEditMode,
    vendors,
  ])

  // Populate form with payment data when in view or edit mode
  useEffect(() => {

    if ((isViewMode || isEditMode) && paymentData) {
      // Set loading flag to prevent useEffect from interfering
      isLoadingData.current = true

      let payment = null
      if (paymentData.data && paymentData.data.length > 0) {
        payment = paymentData.data[0]
      } else if (paymentData.data && paymentData.data.id) {
        payment = paymentData.fileData
      } else if (paymentData.id) {
        payment = paymentData
      } else if (typeof paymentData === 'object' && paymentData !== null) {
        payment = paymentData
      }

      if (payment) {

        setDocumentReference(payment.doc_ref || '')
        setModeOfPayment(payment.mode_of_payment || '')
        setModeSearch(payment.mode_of_payment || '')
        setPaymentDate(payment.payment_date || '')
        setBankName(payment.bank_name || '')
        setCheckNumber(payment.check_number || '')
        setRemarks(payment.remarks || '')
        setCreatedBy(payment.created_by || '')
      } else {
      }

      // Populate payment items
      let hydratedItems = []
      if (paymentData.items && paymentData.items.length > 0) {
        hydratedItems = paymentData.items.map((item, index) => ({
          id: item.id,
          purchaseItemId: item.purchase_item_id,
          invoiceRef: item.invoice_ref || '',
          description: item.product_service_name || item.description || '',
          responsibilityCenter: item.responsibility_center || '',
          gross: parseFloat(item.total_amount_due) || 0,
          paidAmount: parseFloat(item.paid_amount) || 0,
          pendingPayments: parseFloat(item.pending_payments) || 0,
          discAmt: parseFloat(item.discount) || 0,
          vatAmt: parseFloat(item.vat) || 0,
          vatType: item.vat_type || 'VAT-EX',
          whtAmount: parseFloat(item.witholding_tax) || 0,
          amount: parseFloat(item.amount) || 0,
          isOther: false,
        }))
      }

      setPaymentItems(hydratedItems)

      lastJournalGenerationRef.current =
        buildPaymentJournalGenerationSignature(
          hydratedItems,
          payment?.mode_of_payment || '',
          payment?.bank_name || '',
        )

      pendingJournalHydrationRef.current = {
        items: hydratedItems,
        mode: payment?.mode_of_payment || '',
        bank: payment?.bank_name || '',
      }
      journalHydrationSettledRef.current = false

      // Populate journal entries
      // Check if journal entries are in paymentData.journal or as a separate property
      const journalData = paymentData.journal || paymentData.journal_entries || []

      if (journalData && journalData.length > 0) {
        const journal = journalData.map((entry, index) => ({
          id: entry.id,
          account: entry.charts_of_accounts_name,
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
      const attachmentsData = paymentData.attachments || []
      if (attachmentsData && attachmentsData.length > 0) {
        const attachments = attachmentsData.map((att) => ({
          id: att.id,
          fileName: att.name || '',
          file: null, // Lazy-load file data
          remarks: att.remarks || '',
          uploadedBy: att.uploaded_by || 'Current User',
          date: att.uploaded_date || new Date().toLocaleDateString(),
        }))
        setAttachments(attachments)

        // Lazy-load file data after metadata is set
        const paymentId = payment?.id || paymentData.id
        if (paymentId && (isViewMode || isEditMode)) {
          fetchPaymentAttachments(paymentId)
        }
      } else {
        setAttachments([]) // Explicitly set to empty array to prevent empty rows
      }
    }
  }, [isViewMode, isEditMode, paymentData])

  // ── Vendor lookup for edit mode ─────────────────────────────────────────────
  useEffect(() => {
    if ((isViewMode || isEditMode) && paymentData && vendors.length > 0) {
      // Extract payment data
      let payment = null
      if (paymentData.data && paymentData.data.length > 0) {
        payment = paymentData.data[0]
      } else if (paymentData.data && paymentData.data.id) {
        payment = paymentData.data
      } else if (paymentData.id) {
        payment = paymentData
      } else if (typeof paymentData === 'object' && paymentData !== null) {
        payment = paymentData
      }

      if (payment) {
        // Find vendor ID from vendor name when in edit mode
        const vendorName = payment.vendor || ''
        const vendor = vendors.find((v) => (v.name || v.v_name) === vendorName)
        const vendorId = vendor ? vendor.id : ''

        setSelectedVendor(vendorId)
        setVendorSearch(vendorName)
      }

      // Clear loading flag when data loading is complete
      setTimeout(() => {
        isLoadingData.current = false
      }, 100) // Small delay to ensure all state updates are complete
    }
  }, [isViewMode, isEditMode, paymentData, vendors])

  // ── Item helpers ──────────────────────────────────────────────────────────
  const removePaymentItem = (id) =>
    setPaymentItems((prev) => prev.filter((i) => i.id !== id))
  const updatePaymentItem = (id, field, value) =>
    setPaymentItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, [field]: value } : i)),
    )
  const togglePurchaseSelection = (purchaseId) =>
    setSelectedPurchases((prev) =>
      prev.includes(purchaseId)
        ? prev.filter((id) => id !== purchaseId)
        : [...prev, purchaseId],
    )

  // ── Add selected purchases → fetch their line items → map to payment items ──
  const handleAddSelectedPurchases = async () => {
    try {
      if (selectedPurchases.length === 0) {
        setToast({
          type: 'warning',
          message: 'Please select at least one purchase invoice',
        })
        return
      }
      const token = sessionStorage.getItem('authenticated')
      if (!token) throw new Error('No authorization token found')

      const queryParams = new URLSearchParams()
      selectedPurchases.forEach((id) => queryParams.append('purchase_id', id))

      const response = await fetch(
        `${API.paymentsPurchasePayment()}?${queryParams.toString()}`,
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
        throw new Error(result.message || 'Failed to fetch purchase items')

      // ── Map purchase → payment items for partial payments ──────────────────────
      //  For partial payments, we now work with purchase records directly
      //  The user can specify how much to apply to each purchase invoice
      const newItems = result.data.map((s) => {
        const totalDue = parseFloat(s.total_amount_due) || 0
        const paidAmount = parseFloat(s.paid_amount) || 0
        const pendingPayments = parseFloat(s.pending_payments) || 0
        const remainingBalance = totalDue - paidAmount - pendingPayments

        return {
          id: Date.now() + Math.random(),
          purchaseItemId: s.id, // → ci_purchase_id (now using purchase ID)
          vendor: s.vendor || '', // display only
          invoiceRef: s.document_reference || '', // display only
          terms: s.terms || '', // display only
          dateDelivered: s.date_delivered || '', // display only
          dateDue: s.date_due || '', // display only
          remarks: s.remarks || '', // display only
          gross: totalDue, // display only - total amount due
          paidAmount: paidAmount, // display only - amount already paid
          pendingPayments: pendingPayments, // display only - pending payments not yet approved
          discAmt: 0, // display only
          vatAmt: 0, // display only
          whtAmount: 0, // → ci_witholding_tax
          amount: remainingBalance, // → ci_amount_applied (default to remaining balance)
          isOther: false,
        }
      })

      // Clear existing payment items
      setPaymentItems([])
      // Add new items to payment
      setPaymentItems([...newItems])
      setIsModalOpen(false)
      setSelectedPurchases([])
      setToast({
        type: 'success',
        message: `${newItems.length} item(s) added from purchase invoice`,
      })
    } catch (error) {
      console.error('Error adding selected purchases:', error)
      setToast({ type: 'error', message: 'Error: ' + error.message })
    }
  }

  // ── Journal entry helpers ─────────────────────────────────────────────────
  const addJournalEntry = () => {
    const newEntry = {
      id: Date.now(),
      account: '',
      accountSearch: '',
      center: '',
      debit: 0,
      credit: 0,
      isManual: true,
    }
    setJournalEntries((prev) => {
      const updated = [...prev, newEntry]
      return updated
    })
  }
  const removeJournalEntry = (id) =>
    setJournalEntries((prev) => prev.filter((e) => e.id !== id))
  const updateJournalEntry = (id, field, value) => {
    setJournalEntries((prev) => {
      const updated = prev.map((e) => (e.id === id ? { ...e, [field]: value } : e))

      return updated
    })
  }

  // ── Attachment helpers ────────────────────────────────────────────────────
  const addAttachment = () => {
    // Generate a unique ID that won't conflict with existing server IDs
    // Use negative timestamp to distinguish from server IDs (which are positive)
    const newAttachment = {
      id: `new_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      fileName: '',
      file: null,
      remarks: '',
      uploadedBy: 'Current User',
      date: new Date().toLocaleDateString(),
    }
    setAttachments((prev) => {
      const updated = [...prev, newAttachment]
      return updated
    })
  }

  const addAttachmentWithFile = (file) => {
    // Generate a unique ID that won't conflict with existing server IDs
    // Use negative timestamp to distinguish from server IDs (which are positive)
    const newAttachment = {
      id: `new_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      fileName: file.name,
      file: file,
      remarks: '',
      uploadedBy: 'Current User',
      date: new Date().toLocaleDateString(),
    }
    setAttachments((prev) => {
      const updated = [...prev, newAttachment]
      return updated
    })
  }
  const removeAttachment = (id) => {
    setAttachments((prev) => {
      const updated = prev.filter((a) => a.id !== id)
      return updated
    })
  }
  const updateAttachment = (id, field, value) => {

    setAttachments((prev) => {
      const updated = prev.map((att) =>
        att.id === id ? { ...att, [field]: value } : att,
      )
      return updated
    })
  }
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

  const summary = computeSummary(paymentItems)

  // ── Auto-generate journal entries ─────────────────────────────────────────
  //
  //  Per item:
  //    DR  Accounts Payable     amount     ← closes the full AP (liability decreases)
  //    DR  Purchase Discounts   discAmt    ← discount received
  //    DR  Input VAT             vatAmt     ← VAT input claimable
  //    DR  Creditable WHT        whtAmount  ← tax withheld (asset)
  //
  //  One combined:
  //    CR  Cash / Bank           totalCash  ← actual money paid
  //
  //  Balance proof per item:
  //    DR side = amount + discAmt + vatAmt + whtAmount
  //            = (discounted + vatAmt − whtAmt) + discAmt + vatAmt + whtAmount
  //            = discounted + discAmt + 2*vatAmt
  // Payment entry per item:
  //   DR Accounts Payable = net payable already stored on the payment item
  //   CR Cash/Bank = actual payment disbursed
  // The purchase entry already recorded the withholding-tax component.
  // ─────────────────────────────────────────────────────────────────────────
  const generateJournalEntries = () => {
    if (paymentItems.length === 0) {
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

    const apAccount = chartsOfAccounts.find((a) =>
      accountLabel(a).includes('accounts payable'),
    )

    const journalResponsibilityCenter = bulkResponsibilityCenter || ''
    let totalCash = 0
    let totalAP = 0

    paymentItems
      .filter((i) => !i.isOther)
      .forEach((item) => {
        const invoiceAmount = Number(item.amount || 0) // Use amount (To Pay) from user input
        totalCash += invoiceAmount
        totalAP += invoiceAmount
      })

    // DR Accounts Payable — one combined entry
    if (apAccount && totalAP > 0) {
      entries.push({
        id: Date.now() + Math.random(),
        account: apAccount.id,
        accountSearch: apAccount.name,
        center: journalResponsibilityCenter,
        debit: parseFloat(totalAP.toFixed(2)),
        credit: 0,
        isManual: false,
      })
    }

    // CR Cash / Bank — one combined entry
    if (paymentAccount && totalCash > 0) {
      entries.push({
        id: Date.now() + Math.random(),
        account: paymentAccount.id,
        accountSearch: paymentAccount.name,
        center: journalResponsibilityCenter,
        debit: 0,
        credit: parseFloat(totalCash.toFixed(2)),
        isManual: false,
      })
    }

    setJournalEntries(entries)
  }

  // Add a ref to track if we're loading data to prevent race conditions
  const isLoadingData = useRef(false)

  useEffect(() => {
    if (isViewMode) return

    // Hydration schedules state updates that have not been applied yet in
    // this commit. Wait until items/mode/bank match the hydrated snapshot so
    // a stale render cannot regenerate (and wipe) the stored journal entries.
    const pendingHydration = pendingJournalHydrationRef.current
    if (pendingHydration && !journalHydrationSettledRef.current) {
      const settled =
        paymentItems === pendingHydration.items &&
        modeOfPayment === pendingHydration.mode &&
        bankName === pendingHydration.bank
      if (!settled) return
      journalHydrationSettledRef.current = true
    }

    const signature = buildPaymentJournalGenerationSignature(
      paymentItems,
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
    paymentItems,
    modeOfPayment,
    bankName,
    bulkResponsibilityCenter,
    chartsOfAccounts,
    isViewMode,
  ])

  // Separate useEffect to handle when manual entries are added (should not trigger auto-generation)
  useEffect(() => {
    // This effect runs when journalEntries change to ensure manual entries are preserved
    // But it doesn't trigger auto-generation, preventing conflicts
    if (isEditMode && journalEntries.length > 0) {
      const hasManualEntries = journalEntries.some((entry) => entry.isManual)
      if (hasManualEntries) {
      }
    }
  }, [journalEntries, isEditMode])

  // ── Post Transaction ──────────────────────────────────────────────────────
  const fileToBase64 = (file) => {
    // If already a base64 string, return as-is
    if (typeof file === 'string' && file.startsWith('data:')) {
      return Promise.resolve(file)
    }
    // If null or undefined, return null
    if (!file) {
      return Promise.resolve(null)
    }
    // If File or Blob object, convert to base64
    if (file instanceof File || file instanceof Blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.readAsDataURL(file)
        reader.onload = () => resolve(reader.result)
        reader.onerror = (error) => reject(error)
      })
    }
    // Fallback for any other type
    return Promise.resolve(null)
  }

  const handlePostTransaction = async () => {
    if (submittingRef.current) return
    submittingRef.current = true
    setIsSubmitting(true)
    try {
      if (!selectedVendor) {
        setToast({ type: 'warning', message: 'Please select a vendor' })
        return
      }
      if (!modeOfPayment) {
        setToast({ type: 'warning', message: 'Please select mode of payment' })
        return
      }
      if (!paymentDate) {
        setToast({ type: 'warning', message: 'Please select payment date' })
        return
      }
      if (
        (modeOfPayment === 'CHECK' || modeOfPayment === 'BANK_TRANSFER') &&
        !bankName
      ) {
        setToast({ type: 'warning', message: 'Please enter bank name' })
        return
      }
      if (paymentItems.filter((i) => !i.isOther).length === 0) {
        setToast({
          type: 'warning',
          message: 'Please add at least one payment item from a purchase invoice',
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

      // ── payment_items payload — ONLY what the DB schema stores ──
      //   ci_purchase_id    → purchaseItemId
      //   ci_amount_applied → amount_applied
      // Only include payment items if they're not from existing data (new items)
      // In edit mode, existing payment items should not be sent unless they're modified
      const preparedItems = isEditMode
        ? [] // Don't send existing payment items in edit mode
        : paymentItems
          .filter((item) => !item.isOther)
          .map((item) => ({
            purchase_id: item.purchaseItemId,
            amount_applied: item.amount,
          }))

      const preparedJournalEntries = journalEntries.map((entry) => {
        // Look up account ID from account name
        const account = chartsOfAccounts.find(
          (a) =>
            (a.name || a.account_name) === entry.account ||
            (a.name || a.account_name) === entry.accountSearch,
        )
        const accountId = account ? account.id : null

        return {
          account_id: accountId,
          responsibility_center: entry.center || '',
          debit: parseFloat(entry.debit) || 0,
          credit: parseFloat(entry.credit) || 0,
          id: entry.id || null,
        }
      })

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
              name: att.fileName || att.name || '',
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

      // ── payments header payload — matches DB columns exactly ──
      // c_vendor_id, c_document_reference, c_mode_of_payment,
      // c_bank_name, c_check_number, c_payment_date, c_remarks, c_created_by
      const requestPayload = {
        vendor_id: selectedVendor,
        document_reference: documentReference,
        mode_of_payment: modeOfPayment,
        bank_name: bankName || '',
        check_number: checkNumber || '',
        payment_date: paymentDate || new Date().toISOString().split('T')[0],
        remarks,
        total_amount_due: summary.totalCashCollected,
        attachments: preparedAttachments,
      }

      // Only send items and journal entries if NOT editing an approved document
      // For approved documents, only safe fields (document_reference, remarks, attachments) can be changed
      if (!postedLock) {
        requestPayload.payment_items = preparedItems
        requestPayload.journal_entries = preparedJournalEntries
      }

      // Add ID and updated_by for edit mode
      let paymentId = null
      if (isEditMode && paymentData) {
        paymentId = paymentData.data?.[0]?.id || paymentData.id
        if (paymentId) {
          requestPayload.id = paymentId
          requestPayload.updated_by = createdBy
        }
      } else {
        requestPayload.created_by = createdBy
      }

      const url =
        isEditMode && paymentId
          ? API.paymentsById(paymentId)
          : API.payments()

      const method = isEditMode && paymentId ? 'PUT' : 'POST'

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
          message: `Payment ${action} successfully!`,
        }
        setToast(nextToast)
        if (onSuccess) await onSuccess(nextToast)
      } else {
        const action = isEditMode ? 'update' : 'post'
        setToast({
          type: 'error',
          message: result.message || `Failed to ${action} payment`,
        })
      }
    } catch (error) {
      console.error('Error posting payment:', error)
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

      {/* Add Vendor Modal */}
      <RightSideModal
        isOpen={isVendorModalOpen}
        onClose={closeVendorModal}
        title="Create New Vendor"
      >
        <form onSubmit={handleVendorFormSubmit} className="space-y-6">
          <div className="space-y-4">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                Vendor Code <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={vendorForm.code}
                onChange={(e) =>
                  setVendorForm({ ...vendorForm, code: e.target.value })
                }
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"
                placeholder="Enter vendor code..."
                required
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                Vendor Name <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={vendorForm.name}
                onChange={(e) =>
                  setVendorForm({ ...vendorForm, name: e.target.value })
                }
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"
                placeholder="Enter vendor name..."
                required
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                Category
              </label>
              <input
                type="text"
                value={vendorForm.category}
                onChange={(e) =>
                  setVendorForm({ ...vendorForm, category: e.target.value })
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
                value={vendorForm.type}
                onChange={(e) =>
                  setVendorForm({ ...vendorForm, type: e.target.value })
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
                value={vendorForm.address}
                onChange={(e) =>
                  setVendorForm({ ...vendorForm, address: e.target.value })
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
                value={vendorForm.tin}
                onChange={(e) =>
                  setVendorForm({
                    ...vendorForm,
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
                value={vendorForm.details}
                onChange={(e) =>
                  setVendorForm({ ...vendorForm, details: e.target.value })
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
                value={vendorForm.contact}
                onChange={(e) =>
                  setVendorForm({
                    ...vendorForm,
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
              onClick={closeVendorModal}
              className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 text-xs font-black rounded-xl hover:bg-gray-200 transition-all uppercase tracking-widest"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={vendorCreateLoading}
              className="flex-1 px-4 py-3 bg-black text-white text-xs font-black rounded-xl hover:bg-red-600 transition-all uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Plus size={14} />
              {vendorCreateLoading ? 'Creating...' : 'Create Vendor'}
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
            <span className="text-red-600 italic">Payments</span>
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
        {isViewMode&& (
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
                {/* 1. Total Invoice Amount */}
                <SummaryRow
                  label="Total Invoice Amount:"
                  value={fmt(summary.totalGross)}
                />

                {/* 2. Total Paid Amount */}
                <SummaryRow
                  label="Total Paid Amount:"
                  value={fmt(summary.totalPaid)}
                  textColor="text-green-600"
                />

                {/* 3. Total Pending Payments */}
                <SummaryRow
                  label="Total Pending Payments:"
                  value={fmt(summary.totalPending)}
                  textColor="text-orange-600"
                />

                {/* 4. Remaining Balance - Red Left Border + Bottom Zinc Line */}
                <SummaryRow
                  label="Remaining Balance:"
                  value={fmt(summary.totalGross - summary.totalPaid - summary.totalPending)}
                  containerClassName="p-2 rounded-md bg-red-50/70 border-l-3 border-red-500 my-1"
                />

                {/* 5. Current Payment Amount */}
                <SummaryRow
                  label="Current Payment:"
                  value={fmt(summary.totalCashCollected)}
                  badge="(+)"
                  badgeColor="text-zinc-400"
                  textColor="text-blue-600"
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

          {/* ── MAIN CONTENT ── */}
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
                      {/* Vendor Selection */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                          Vendor <span className="text-red-500">*</span>
                        </label>
                        {vendorLoading ? (
                          <div className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800">
                            Loading vendors...
                          </div>
                        ) : (
                          <SearchableDropdown
                            disabled={isViewMode || postedLock}
                            placeholder="Search vendor..."
                            value={vendorSearch}
                            onChange={(v) => {
                              setVendorSearch(v)
                              setSelectedVendor('')
                            }}
                            onSelect={(opt) => {
                              setSelectedVendor(opt.value)
                              setVendorSearch(opt.label)
                            }}
                            options={vendorOptions}
                            inputClassName={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${!vendorSearch ? 'border-red-500' : 'border-zinc-300'}`}
                            emptyText={vendorError || 'No vendors found'}
                            dropdownFooter={
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={openVendorModal}
                                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-black text-white text-[11px] font-black rounded-xl hover:bg-red-600 transition-all"
                              >
                                <Plus size={12} /> Add Vendor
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

                      {/* Payment Date */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                          Payment Date <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          value={paymentDate}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          disabled={isViewMode || postedLock}
                          className={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${isViewMode ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''} ${!paymentDate ? 'border-red-500' : 'border-zinc-300'}`}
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
              {/* PAYMENT ITEMS */}
              <section className={`bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden ${postedLock ? 'posted-lock-zone' : ''}`}>
                <div className="px-4 py-2.5 bg-zinc-900 text-white flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center font-semibold text-sm">
                      <Wallet size={14} />
                    </div>
                    <div>
                      <h2 className="text-base font-bold tracking-tight">
                        Payment Items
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
                              paymentItems.forEach((item) =>
                                updatePaymentItem(
                                  item.id,
                                  'responsibilityCenter',
                                  opt.value,
                                ),
                              )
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
                        setIsPaymentItemsCollapsed(!isPaymentItemsCollapsed)
                      }
                      className="text-white bg-red-600 hover:bg-red-700 p-2 rounded-lg transition-colors"
                      title={isPaymentItemsCollapsed ? 'Expand' : 'Collapse'}
                    >
                      {isPaymentItemsCollapsed ? (
                        <ChevronDown size={16} />
                      ) : (
                        <ChevronUp size={16} />
                      )}
                    </button>
                  </div>
                </div>

                {!isPaymentItemsCollapsed && (
                  <>
                    <div className="overflow-x-auto custom-scrollbar">
                      <table
                        className="w-full text-left text-xs text-slate-600"
                        style={{ tableLayout: 'fixed', minWidth: 1200 }}
                      >
                        <colgroup>
                          <col style={{ width: '15%' }} />
                          <col style={{ width: '15%' }} />
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '6%' }} />
                        </colgroup>
                        <thead className="bg-zinc-100 border-b border-zinc-200 uppercase font-bold text-zinc-700 tracking-wider">
                          <tr>
                            <th className="py-3 px-2 min-w-[120px] text-center">
                              Purchase ID
                            </th>
                            <th className="py-3 px-2 min-w-[120px] text-center">
                              Doc Ref
                            </th>
                            <th className="py-3 px-2 min-w-[120px] text-center">
                              Amount Due
                            </th>
                            <th className="py-3 px-2 min-w-[120px] text-center">
                              Paid Amount
                            </th>
                            <th className="py-3 px-2 min-w-[120px] text-center">
                              Pending Payments
                            </th>
                            <th className="py-3 px-2 min-w-[120px] text-center">
                              To Pay
                            </th>
                            <th className="py-3 px-2 w-10 text-center"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200">
                          {paymentItems.map((item) => (
                            <tr
                              key={item.id}
                              className="hover:bg-gray-50/50 transition-colors"
                            >
                              <td className="py-2 px-2 text-center">
                                <span className="font-mono text-[11px] bg-gray-100 px-2 py-0.5 rounded text-gray-700">
                                  {item.purchaseItemId || '—'}
                                </span>
                              </td>
                              <td className="py-2 px-2 text-center">
                                <span className="font-mono text-[11px] bg-gray-100 px-2 py-0.5 rounded text-gray-700">
                                  {item.invoiceRef || '—'}
                                </span>
                              </td>
                              <td className="py-2 px-2 text-[12px] font-bold text-center text-gray-800 tabular-nums">
                                {fmt(item.gross || 0)}
                              </td>
                              <td className="py-2 px-2 text-[12px] font-bold text-center text-green-600 tabular-nums">
                                {fmt(item.paidAmount || 0)}
                              </td>
                              <td className="py-2 px-2 text-[12px] font-bold text-center text-orange-600 tabular-nums">
                                {fmt(item.pendingPayments || 0)}
                              </td>
                              <td className="py-2 px-2 text-center">
                                {!isViewMode && !isEditMode ? (
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={item.amount || ''}
                                    onChange={(e) => {
                                      const value = parseFloat(e.target.value) || 0
                                      const maxValue = item.gross - item.paidAmount - item.pendingPayments
                                      if (value > maxValue) {
                                        setToast({
                                          type: 'warning',
                                          message: `TO PAY cannot exceed remaining balance of ${fmt(maxValue)}`,
                                        })
                                        updatePaymentItem(item.id, 'amount', maxValue)
                                      } else {
                                        updatePaymentItem(item.id, 'amount', value)
                                      }
                                    }}
                                    className={`w-full px-2 py-1 text-right border rounded focus:outline-none focus:ring-2 text-xs ${item.amount > (item.gross - item.paidAmount - item.pendingPayments)
                                      ? 'border-red-500 focus:ring-red-500 bg-red-50'
                                      : 'border-gray-300 focus:ring-blue-500'
                                      }`}
                                    placeholder="0.00"
                                    title={`Maximum allowed: ${fmt(Math.max(0, item.gross - item.paidAmount - item.pendingPayments))}`}
                                  />
                                ) : (
                                  <span className="font-bold text-gray-800 tabular-nums">
                                    {fmt(item.amount || 0)}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-1 text-center">
                                {!isViewMode && !isEditMode && (
                                  <button
                                    onClick={() => removePaymentItem(item.id)}
                                    className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t-2 border-gray-200 bg-gray-50/80 font-black text-xs">
                          <tr>
                            {/* Spans Purchase ID and Doc Ref (2 columns) */}
                            <td
                              colSpan={2}
                              className="py-3 px-2 text-[13px] uppercase text-gray-900 text-left pl-4"
                            >
                              Totals
                            </td>

                            {/* AMOUNT DUE TOTAL */}
                            <td className="py-3 px-2 text-center tabular-nums text-gray-900">
                              {fmt(paymentItems.reduce((sum, item) => sum + (item.gross || 0), 0))}
                            </td>

                            {/* PAID AMOUNT TOTAL */}
                            <td className="py-3 px-2 text-center tabular-nums text-green-600">
                              {fmt(paymentItems.reduce((sum, item) => sum + (item.paidAmount || 0), 0))}
                            </td>

                            {/* PENDING PAYMENTS TOTAL */}
                            <td className="py-3 px-2 text-center tabular-nums text-orange-600">
                              {fmt(paymentItems.reduce((sum, item) => sum + (item.pendingPayments || 0), 0))}
                            </td>

                            {/* TO PAY TOTAL */}
                            <td className="py-3 px-2 text-center tabular-nums text-blue-600">
                              {fmt(paymentItems.reduce((sum, item) => sum + (item.amount || 0), 0))}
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
                          <Plus size={12} /> Add Purchase Invoices
                        </button>
                        <span className="text-xs text-zinc-500 font-medium">
                          {paymentItems.length}{' '}
                          {paymentItems.length === 1 ? 'invoice' : 'invoices'} added
                        </span>
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* JOURNAL ENTRIES */}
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
                        <colgroup>
                          <col style={{ width: '35%' }} />
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '18%' }} />
                          <col style={{ width: '22%' }} />
                          <col style={{ width: '6%' }} />
                        </colgroup>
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
                        <tbody className="divide-y divide-zinc-200 text-zinc-800">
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
                                <td className="py-2 px-3 text-center">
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
                                <td className="py-2 px-3 text-center font-mono">
                                  <input
                                    disabled={isViewMode}
                                    className={`${tableInput + ' font-black text-center'} ${isViewMode ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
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
                                  />
                                </td>
                                <td className="py-2 px-3 text-center font-mono">
                                  <input
                                    disabled={isViewMode}
                                    className={`${tableInput + ' font-black text-center text-red-600'} ${isViewMode ? 'bg-transparent text-gray-200 cursor-not-allowed' : ''}`}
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
                                <td className="py-2 px-3 text-center">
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
                                <td className="py-2 px-3 text-center">
                                  {!isViewMode && entry.isManual ? (
                                    <button
                                      className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors"
                                      onClick={() => removeJournalEntry(entry.id)}
                                    >
                                      <Trash2 size={15} className="mx-auto" />
                                    </button>
                                  ) : (
                                    <span className="text-gray-300 text-[11px] italic">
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
                          onClick={() => addJournalEntry(bulkResponsibilityCenter)}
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

              {/* ATTACHMENTS & REMARKS */}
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
                    {attachmentsLoading ? (
                      <div className="flex items-center justify-center py-8">
                        <div className="flex flex-col items-center gap-2">
                          <div className="w-8 h-8 border-4 border-red-200 border-t-red-600 rounded-full animate-spin"></div>
                          <span className="text-xs text-gray-500 font-medium">Loading attachments...</span>
                        </div>
                      </div>
                    ) : (
                      <div className="overflow-x-auto custom-table-scroller">
                      <table
                        className="w-full text-center"
                        style={{ tableLayout: 'fixed', minWidth: 600 }}
                      >
                        <colgroup>
                          <col style={{ width: '25%' }} />
                          <col style={{ width: '25%' }} />
                          <col style={{ width: '25%' }} />
                          <col style={{ width: '15%' }} />
                          <col style={{ width: '10%' }} />
                        </colgroup>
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
                        <tbody className="divide-y divide-zinc-200">
                          {attachments.map((file) => (
                            <tr key={file.id}>
                              <td className="py-2 px-1">
                                <input
                                  disabled={isViewMode}
                                  className={`${tableInput} ${isViewMode ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  placeholder="e.g. Invoice_Scan"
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
                                        onError={(e) => {
                                          let fixedSrc = file.file.replace(/\s/g, '')
                                          const base64Content =
                                            fixedSrc.split(',')[1]
                                          if (base64Content) {
                                            const paddingNeeded =
                                              (4 - (base64Content.length % 4)) % 4
                                            if (paddingNeeded > 0) {
                                              e.target.src =
                                                fixedSrc.split(',')[0] +
                                                ',' +
                                                base64Content +
                                                '='.repeat(paddingNeeded)
                                              return
                                            }
                                          }
                                          e.target.style.display = 'none'
                                          const fallback =
                                            document.createElement('span')
                                          fallback.className =
                                            'text-red-600 text-[10px] font-bold'
                                          fallback.textContent = 'Image error'
                                          e.target.parentNode.appendChild(fallback)
                                        }}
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
                                    className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    )}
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

      {/* ── PURCHASE INVOICE MODAL ── */}
      <RightSideModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Select Purchase Invoices"
        size="3xl"
      >
        <div className="space-y-4">
          <p className="text-[12px] text-gray-500 font-semibold">
            Select outstanding purchase invoices to pay. Their line items will be
            fetched and amounts auto-computed (Discounted + VAT − WHT).
          </p>

          {purchaseDataLoading ? (
            <div className="p-8 bg-gray-50 rounded-xl border border-gray-200 text-center">
              <p className="text-[12px] text-gray-400 font-bold animate-pulse">
                Loading purchase invoices…
              </p>
            </div>
          ) : purchaseDataError ? (
            <div className="p-4 bg-red-50 rounded-xl border border-red-200 text-center">
              <p className="text-[12px] text-red-600 font-bold">
                {purchaseDataError}
              </p>
            </div>
          ) : purchaseData.length === 0 ? (
            <div className="p-8 bg-gray-50 rounded-xl border border-gray-200 text-center">
              <p className="text-[12px] text-gray-400 font-bold">
                No outstanding purchase invoices found.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden border border-gray-200 rounded-xl">
              <div className="max-h-[440px] overflow-y-auto custom-table-scroller">
                <table className="w-full" style={{ tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '40%' }} />
                    <col style={{ width: '18%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: '16%' }} />
                    <col style={{ width: '14%' }} />
                    <col style={{ width: '14%' }} />
                  </colgroup>
                  <thead className="bg-black sticky top-0 z-10">
                    <tr>
                      {[
                        '',
                        'Vendor',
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
                    {purchaseData.map((purchase, idx) => {
                      const isChecked = selectedPurchases.includes(purchase.id)
                      return (
                        <tr
                          key={purchase.id}
                          onClick={() => togglePurchaseSelection(purchase.id)}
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
                                onChange={() => togglePurchaseSelection(purchase.id)}
                                className="h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"
                              />
                            </div>
                          </td>
                          <td
                            className="px-4 py-3 text-center text-[12px] font-bold text-gray-900 truncate"
                            title={purchase.vendor}
                          >
                            {purchase.vendor || '—'}
                          </td>
                          <td className="px-4 py-3 text-center text-[11px] font-mono font-bold text-gray-700">
                            {purchase.doc_ref || '—'}
                          </td>
                          <td className="px-4 py-3 text-center text-[11px] font-bold text-gray-500 uppercase">
                            {purchase.terms || '—'}
                          </td>
                          <td className="px-4 py-3 text-center text-[11px] font-mono text-gray-600">
                            {purchase.date_due || '—'}
                          </td>
                          <td className="px-4 py-3 text-center text-[12px] font-black tabular-nums text-gray-900">
                            {parseFloat(purchase.amount_due || 0).toLocaleString(
                              'en-PH',
                              { minimumFractionDigits: 2 },
                            )}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 text-[10px] font-black rounded-full border ${purchase.status === 'PAID'
                                ? 'bg-green-50 text-green-700 border-green-200'
                                : purchase.status === 'PARTIALLY PAID'
                                  ? 'bg-yellow-50 text-yellow-700 border-yellow-200'
                                  : purchase.status === 'UNPAID'
                                    ? 'bg-red-50 text-red-700 border-red-200'
                                    : 'bg-gray-50 text-gray-600 border-gray-200'
                                }`}
                            >
                              {purchase.status || 'UNKNOWN'}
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

          {selectedPurchases.length > 0 && (
            <div className="px-3 py-2 bg-red-50 border border-red-100 rounded-lg text-center">
              <p className="text-[11px] font-black text-red-600 uppercase tracking-wide">
                {selectedPurchases.length} invoice
                {selectedPurchases.length > 1 ? 's' : ''} selected
              </p>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              onClick={() => {
                setIsModalOpen(false)
                setSelectedPurchases([])
              }}
              className="px-4 py-2 bg-gray-100 text-gray-600 text-[12px] font-black rounded-lg hover:bg-gray-200 transition-colors uppercase"
            >
              Cancel
            </button>
            <button
              onClick={handleAddSelectedPurchases}
              disabled={selectedPurchases.length === 0}
              className={`px-6 py-2 text-[12px] font-black rounded-lg uppercase tracking-wider transition-colors ${selectedPurchases.length === 0
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                : 'bg-red-600 text-white hover:bg-red-700 shadow-md shadow-red-200'
                }`}
            >
              Add{' '}
              {selectedPurchases.length > 0 ? `(${selectedPurchases.length})` : ''}{' '}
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
      <div className="flex items-center justify-between p-4">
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
