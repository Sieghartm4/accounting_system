import React, { useState, useRef } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  Save,
  Plus,
  Trash2,
  Wallet,
  FileText,
  Paperclip,
  Calculator,
  Layers,
  Landmark,
  Minus,
  Search,
  ChevronDown,
  ChevronUp,
  Receipt,
  Divide,
  TrendingUp
} from 'lucide-react'
import ReactDOM from 'react-dom'
import { DynamicToast, RightSideModal } from '../../components/ui'
import useSalesForm, { fmt, useDragToScroll } from './useSales'
import useResponsibilityCenter from '../responsibility_center/useResponsibilityCenter'
import { getItemResponsibilityCenter } from '../../utils/responsibilityCenterDefaults'
import { filterActiveMasterRows } from '../../utils/activeMasterFilter'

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

  React.useEffect(() => {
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
  onFocus,
  dropdownFooter,
}) {
  const [open, setOpen] = useState(false)
  const anchorRef = React.useRef(null)
  const closeTimer = React.useRef(null)
  const filtered = options.filter(
    (o) =>
      !value ||
      o.label.toLowerCase().includes(value.toLowerCase()) ||
      (o.sublabel || '').toLowerCase().includes(value.toLowerCase()),
  )
  const handleBlur = () => {
    if (!disabled) closeTimer.current = setTimeout(() => setOpen(false), 180)
  }
  const handleFocus = () => {
    if (disabled) return
    clearTimeout(closeTimer.current)
    setOpen(true)
    if (onFocus) onFocus()
  }
  const handleSelect = (opt) => {
    clearTimeout(closeTimer.current)
    onSelect(opt)
    setOpen(false)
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
// Helper Functions
// ─────────────────────────────────────────────────────────────────────────────
// Format price for display (adds commas to integers, allows unlimited decimals)
const formatPriceDisplay = (value) => {
  if (value === '' || value === null || value === undefined) return ''

  // Ensure we are working with a string
  const stringValue = String(value)

  // Split the integer part and the decimal part
  const parts = stringValue.split('.')
  const integerPart = parts[0]
  const decimalPart = parts.length > 1 ? parts[1] : null

  // Add commas to the integer part (e.g., 98732123 -> 98,732,123)
  let formattedInteger = ''
  if (integerPart) {
    // Regex to add commas every 3 digits
    formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  }

  // If the user typed a dot, reattach the dot and all exact decimal digits
  if (decimalPart !== null) {
    return `${formattedInteger}.${decimalPart}`
  }

  return formattedInteger
}

// Parse price input (keeps it as a safe string to preserve dots and zeros)
const parsePriceInput = (input) => {
  if (input === '' || input === null || input === undefined) return ''

  // Strip everything except digits and the decimal dot
  let cleaned = String(input).replace(/[^0-9.]/g, '')

  // Prevent multiple decimal dots (e.g., 1.2.3 becomes 1.23)
  const parts = cleaned.split('.')
  if (parts.length > 2) {
    cleaned = parts[0] + '.' + parts.slice(1).join('')
  }

  // Return as a STRING so React doesn't delete trailing dots or zeros while typing
  return cleaned
}
// ─────────────────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────────────────
export default function SalesForm({
  onBack,
  onSuccess,
  isViewMode = false,
  isEditMode = false,
  isPostedLocked = false,
  salesData = null,
} = {}) {
  const form = useSalesForm({ isViewMode, isEditMode, isPostedLocked, salesData, onBack, onSuccess })
  const isDisabled = isViewMode && !isEditMode
  const postedLock = isPostedLocked && !isViewMode
  const salesItemsScrollRef = useDragToScroll()

  const fileInputRef = useRef(null)

  const handleAddAttachmentClick = () => {
    fileInputRef.current?.click()
  }

  const handleFileInputChange = (e) => {
    const file = e.target.files[0]
    if (file) {
      form.addAttachmentWithFile(file)
    }
    // Reset the input so the same file can be selected again if needed
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const {
    responsibilityCenters,
    loading: responsibilityCentersLoading,
    error: responsibilityCentersError,
  } = useResponsibilityCenter()

  const [bulkResponsibilityCenter, setBulkResponsibilityCenter] = useState('')
  const [isSalesItemsCollapsed, setIsSalesItemsCollapsed] = useState(false)
  const [isJournalEntriesCollapsed, setIsJournalEntriesCollapsed] = useState(false)
  const [isBasicDetailsCollapsed, setIsBasicDetailsCollapsed] = useState(false)

  // Inactive responsibility centers are hidden, but any center already used
  // by the loaded items / journal entries stays visible (edit/view mode).
  const referencedCenterNames = [
    ...form.salesItems.map((item) => getItemResponsibilityCenter(item)),
    ...form.journalEntries.map((entry) => entry.center),
    bulkResponsibilityCenter,
  ].filter(Boolean)
  const activeResponsibilityCenters = filterActiveMasterRows(
    responsibilityCenters,
    referencedCenterNames,
    'name',
  )
  const responsibilityCenterOptions = activeResponsibilityCenters.map(
    (center) => ({
      label: center.name || '',
      sublabel: center.department || '',
      value: center.name || '',
    }),
  )

  const modeOfPaymentOptions = [
    'CASH',
    'CHECK',
    'BANK_TRANSFER',
    'CARD',
    'E-WALLET',
    'OTHERS',
  ]
  const categoryOptions = [
    'OPERATIONAL EXPENSES',
    'ADMINISTRATIVE EXPENSES',
    'MARKETING EXPENSES',
    'MAINTENANCE EXPENSES',
    'UTILITIES EXPENSES',
    'RENT EXPENSES',
    'SUPPLIES EXPENSES',
    'PROFESSIONAL FEES',
    'INSURANCE EXPENSES',
    'OTHER EXPENSES',
  ]
  const termsOptions = ['DAYS', 'MONTHS', 'DURATION OF TIME']

  const inputBase =
    'w-full px-3 py-1.5 rounded-lg text-[12px] font-bold outline-none transition-all ' +
    (isDisabled
      ? 'bg-gray-100 border border-gray-300 text-black cursor-not-allowed'
      : 'bg-gray-50 border border-gray-200 text-black focus:ring-1 focus:ring-red-500 text-center')

  const tableInput =
    'w-full rounded-md px-1 py-1 text-[13px] font-bold text-center outline-none ' +
    (isDisabled
      ? 'bg-gray-100 border border-gray-300 text-black cursor-not-allowed'
      : 'bg-gray-50/50 focus:ring-1 focus:ring-red-400')

  const pctInput = tableInput + ' pr-1'
  const fadeInUp = {
    hidden: { opacity: 0, y: 15 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
  }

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
    const payload = {
      ...customerForm,
      tin: customerForm.tin?.replace(/\D/g, '').slice(0, 14),
      contact: customerForm.contact?.slice(0, 15),
    }
    const result = await form.createCustomer(payload)

    if (!result.success) {
      form.setToast({
        type: 'error',
        message: result.message || 'Failed to create customer',
      })
      return
    }

    const createdCustomer = result.data
    form.setSelectedCustomer(createdCustomer.id || '')
    form.setCustomerSearch(createdCustomer.name || createdCustomer.code || '')
    form.setToast({
      type: 'success',
      message: `Customer "${createdCustomer.name || createdCustomer.code}" added successfully.`,
    })
    closeCustomerModal()
  }

  const [isProductModalOpen, setIsProductModalOpen] = useState(false)
  const [productForm, setProductForm] = useState({
    code: '',
    name: '',
    type: '',
    category: '',
    sales_price: '',
    purchase_price: '',
    unit: '',
  })

  const openProductModal = () => {
    setProductForm({
      code: '',
      name: '',
      type: '',
      category: '',
      sales_price: '',
      purchase_price: '',
      unit: '',
    })
    setIsProductModalOpen(true)
  }

  const closeProductModal = () => {
    setIsProductModalOpen(false)
    setProductForm({
      code: '',
      name: '',
      type: '',
      category: '',
      sales_price: '',
      purchase_price: '',
      unit: '',
    })
  }

  const handleProductFormSubmit = async (e) => {
    e.preventDefault()
    const result = await form.createProduct(productForm)

    if (!result.success) {
      form.setToast({
        type: 'error',
        message: result.message || 'Failed to create product',
      })
      return
    }

    const createdProduct = result.data
    const currentItemId = form.salesItems[form.salesItems.length - 1]?.id
    if (currentItemId) {
      form.updateSalesItem(currentItemId, 'productId', createdProduct.id || '')
      form.updateSalesItem(
        currentItemId,
        'productSearch',
        createdProduct.name || createdProduct.code || '',
      )
    }
    form.setToast({
      type: 'success',
      message: `Product "${createdProduct.name || createdProduct.code}" added successfully.`,
    })
    closeProductModal()
  }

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

      {form.toast && (
        <DynamicToast
          type={form.toast.type}
          message={form.toast.message}
          onClose={() => form.setToast(null)}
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

      <RightSideModal
        isOpen={isProductModalOpen}
        onClose={closeProductModal}
        title="Add Product/Service"
      >
        <form onSubmit={handleProductFormSubmit} className="space-y-6">
          <div className="space-y-4">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                Product/Service Code <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={productForm.code}
                onChange={(e) =>
                  setProductForm({ ...productForm, code: e.target.value })
                }
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"
                placeholder="Enter product/service code..."
                required
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                Product/Service Name <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={productForm.name}
                onChange={(e) =>
                  setProductForm({ ...productForm, name: e.target.value })
                }
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"
                placeholder="Enter product/service name..."
                required
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                Type <span className="text-red-600">*</span>
              </label>
              <select
                value={productForm.type}
                onChange={(e) =>
                  setProductForm({ ...productForm, type: e.target.value })
                }
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all appearance-none cursor-pointer"
                required
              >
                <option value="">Select type...</option>
                <option value="product">Product</option>
                <option value="service">Service</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                Category
              </label>
              <input
                type="text"
                value={productForm.category}
                onChange={(e) =>
                  setProductForm({ ...productForm, category: e.target.value })
                }
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"
                placeholder="Enter category..."
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                  Sales Price
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={productForm.sales_price}
                  onChange={(e) =>
                    setProductForm({ ...productForm, sales_price: e.target.value })
                  }
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                  Purchase Price
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={productForm.purchase_price}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      purchase_price: e.target.value,
                    })
                  }
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all"
                  placeholder="0.00"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-700 mb-2">
                Unit
              </label>
              <select
                value={productForm.unit}
                onChange={(e) =>
                  setProductForm({ ...productForm, unit: e.target.value })
                }
                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all appearance-none cursor-pointer"
              >
                <option value="">Select unit...</option>
                <option value="pcs">Pieces</option>
                <option value="kg">Kilograms</option>
                <option value="l">Liters</option>
                <option value="m">Meters</option>
                <option value="box">Box</option>
                <option value="hour">Hour</option>
                <option value="day">Day</option>
                <option value="service">Service</option>
              </select>
            </div>
          </div>
          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={closeProductModal}
              className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 text-xs font-black rounded-xl hover:bg-gray-200 transition-all uppercase tracking-widest"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-3 bg-black text-white text-xs font-black rounded-xl hover:bg-red-600 transition-all uppercase tracking-widest flex items-center justify-center gap-2"
            >
              <Plus size={14} />
              Create Product/Service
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
          <span className="text-white"> Go Back</span>
        </nav>
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-black rounded-lg text-red-500 shadow-lg shadow-black/20">
            <TrendingUp size={24} />
          </div>
          <h1 className="text-4xl font-black text-black tracking-tighter">
            Sales <span className="text-red-600 italic">Order</span>
          </h1>
        </div>
        {!isDisabled && (
          <div className="flex items-center gap-2">
            {postedLock && (
              <span className="px-3 py-1.5 bg-amber-100 border border-amber-400 text-amber-800 text-[11px] font-black rounded-lg uppercase tracking-wide">
                APPROVED - only remarks, attachments &amp; reference editable
              </span>
            )}
            <button className="px-4 py-2 bg-white border border-gray-200 text-[12px] font-black text-gray-400 rounded-lg hover:bg-gray-50 transition-all uppercase">
              Save Draft
            </button>
            <button
              onClick={form.handlePostTransaction}
              disabled={form.isSubmitting}
              className="px-6 py-2 bg-green-600 text-white text-[12px] font-black rounded-lg hover:bg-green-700 transition-all uppercase tracking-[2px] flex items-center gap-2 shadow-md shadow-green-200 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Save size={14} /> {form.isSubmitting ? 'Saving...' : 'Post Transaction'}
            </button>
          </div>
        )}
        {isDisabled &&(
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
                  <h3 className="text-sm font-bold tracking-tight">Financial Summary</h3>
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
                  value={fmt(form.summary.totalSalesPrice)}
                />

                {/* 2. Total Discount (-) */}
                <SummaryRow
                  label="Total Discount:"
                  value={fmt(form.summary.totalDiscount)}
                  badge="(-)"
                  badgeColor="text-red-500"
                  valuePrefix="-"
                  textColor="text-red-600"
                />

                {/* 3. Total Discounted Amount - Red Left Border + Bottom Zinc Line */}
                <SummaryRow
                  label="Total Discounted Amount:"
                  value={fmt(form.summary.totalDiscounted)}
                  containerClassName="p-2 rounded-md bg-red-50/70 border-l-3 border-red-500 my-1"
                />

                {/* 4. Total Output VAT (+) - Border explicitly removed (border-b-0) */}
                <SummaryRow
                  label="Total VAT (%):"
                  value={fmt(form.summary.totalVAT)}
                  badge="(+)"
                  badgeColor="text-zinc-400"
                  containerClassName="py-1 border-b-0"
                />

                {/* TAXABLE CATEGORY BREAKDOWN */}
                <div className="bg-zinc-50 border border-zinc-200/80 rounded-md p-2 space-y-1 my-1">
                  <div className="text-xs font-black uppercase tracking-wider text-zinc-500 mb-1 flex items-center gap-1">
                    <Receipt size={20} className="text-red-600" /> Taxable Breakdown
                  </div>
                  <hr />
                  <SummaryRow
                    label="VATable Sales:"
                    value={fmt(form.summary.vatableSales)}
                    isNested
                  />
                  <SummaryRow
                    label="VAT-Exempt Sales:"
                    value={fmt(form.summary.vatExemptSales)}
                    isNested
                  />
                  <SummaryRow
                    label="Zero Rated Sales:"
                    value={fmt(form.summary.zeroRatedSales)}
                    isNested
                  />
                  <SummaryRow
                    label="Total Non-VAT Discount:"
                    value={fmt(form.summary.totalNoVatDiscount)}
                    textColor="text-zinc-500"
                    isNested
                  />
                </div>

                {/* 5. Total Net of VAT */}
                <SummaryRow
                  label="Total Net of VAT:"
                  value={fmt(form.summary.totalNetOfVat)}
                />

                {/* 6. Total Withholding Tax (-) */}
                <SummaryRow
                  label="Total Withholding Tax (WHT):"
                  value={fmt(form.summary.totalWHT)}
                  badge="(-)"
                  badgeColor="text-red-500"
                  valuePrefix="-"
                  textColor="text-red-600"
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
                    <TotalHeroAmount value={form.summary.totalAmountDue} fmt={fmt} />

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
                    <h2 className="text-base font-bold tracking-tight">Basic Details</h2>
                  </div>
                  <button
                    onClick={() => setIsBasicDetailsCollapsed(!isBasicDetailsCollapsed)}
                    className="text-white bg-red-600 hover:bg-red-700 p-2 rounded-lg transition-colors"
                    title={isBasicDetailsCollapsed ? 'Expand' : 'Collapse'}
                  >
                    {isBasicDetailsCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                  </button>
                </div>
                {!isBasicDetailsCollapsed && (
                  <div className="p-4">
                    <div className="grid gap-4 grid-cols-5">
                      {/* Customer */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                          Customer <span className="text-red-500">*</span>
                        </label>
                        {isDisabled || postedLock ? (
                          <div className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800">
                            {form.customerSearch || 'No customer selected'}
                          </div>
                        ) : form.customerLoading ? (
                          <div className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800">
                            Loading customers...
                          </div>
                        ) : (
                          <SearchableDropdown
                            placeholder="Select Customer..."
                            value={form.customerSearch}
                            onChange={(v) => {
                              form.setCustomerSearch(v)
                              form.setSelectedCustomer('')
                            }}
                            onSelect={(opt) => {
                              form.setSelectedCustomer(opt.value)
                              form.setCustomerSearch(opt.label)
                            }}
                            options={form.customerOptions}
                            inputClassName={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${!form.customerSearch ? 'border-red-500' : 'border-zinc-300'}`}
                            emptyText={form.customerError || 'No customers found'}
                            dropdownFooter={
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                }}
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
                          Reference Number
                        </label>
                        <input
                          type="text"
                          placeholder="INV-000"
                          value={form.documentReference}
                          onChange={(e) => form.setDocumentReference(e.target.value)}
                          disabled={isDisabled}
                          className={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${isDisabled ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''} ${!form.documentReference ? 'border-red-500' : 'border-zinc-300'}`}
                        />
                      </div>
                      {/* Terms */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                          Terms <span className="text-red-500">*</span>
                        </label>
                        <div className="grid grid-cols-2 gap-1">
                          <select
                            disabled={isDisabled || postedLock}
                            value={form.termsOption}
                            onChange={(e) => form.setTermsOption(e.target.value)}
                            className={`w-full px-2 py-1.5 rounded-lg text-[12px] font-bold outline-none transition-all ${isDisabled ? 'bg-gray-100 border border-gray-300 text-black cursor-not-allowed' : 'bg-white border border-gray-200 text-black focus:ring-1 focus:ring-red-500'}`}
                          >
                            {termsOptions.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                          <input
                            disabled={isDisabled || postedLock}
                            type="number"
                            placeholder="Number"
                            value={form.termsNumber}
                            onChange={(e) => form.setTermsNumber(e.target.value)}
                            className={`w-full px-2 py-1.5 rounded-lg text-[12px] font-bold outline-none transition-all ${isDisabled ? 'bg-gray-100 border border-gray-300 text-black cursor-not-allowed' : 'bg-white border border-gray-200 text-black focus:ring-1 focus:ring-red-500'}`}
                          />
                        </div>
                      </div>
                      {/* Date Delivered */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                          Date Delivered
                        </label>
                        <input
                          type="date"
                          disabled={isViewMode || postedLock}
                          value={form.dateDelivered}
                          onChange={(e) => form.setDateDelivered(e.target.value)}
                          className={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${isDisabled ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''} ${!form.dateDelivered ? 'border-red-500' : 'border-zinc-300'}`}
                        />
                      </div>
                      {/* Date Due */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                          Date Due
                        </label>
                        <input
                          type="date"
                          disabled={isViewMode || postedLock}
                          value={form.dateDue}
                          onChange={(e) => form.setDateDue(e.target.value)}
                          className={`w-full bg-white border rounded-lg px-3 py-2 text-sm text-zinc-800 focus:ring-2 focus:ring-red-600 focus:border-red-600 outline-none transition-all ${isDisabled ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''} ${!form.dateDue ? 'border-red-500' : 'border-zinc-300'}`}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* 1. SALES ITEMS */}
              <section className={`bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden ${postedLock ? 'posted-lock-zone' : ''}`}>
                <div className="px-4 py-2.5 bg-zinc-900 text-white flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center font-semibold text-sm">
                      <Wallet size={14} />
                    </div>
                    <div>
                      <h2 className="text-base font-bold tracking-tight">Sales Items</h2>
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
                              form.salesItems.forEach((item) =>
                                form.updateSalesItem(
                                  item.id,
                                  'responsibilityCenter',
                                  opt.value,
                                ),
                              )
                              form.journalEntries.forEach((entry) =>
                                form.updateJournalEntry(entry.id, 'center', opt.value),
                              )
                            }}
                            options={responsibilityCenterOptions}
                            inputClassName="w-full bg-transparent text-gray-900 placeholder-gray-400 text-[11px] font-medium outline-none border-none focus:ring-0 p-0"
                            emptyText={
                              responsibilityCentersError ||
                              'No responsibility centers found'
                            }
                            disabled={isDisabled}
                          />
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => setIsSalesItemsCollapsed(!isSalesItemsCollapsed)}
                      className="text-white bg-red-600 hover:bg-red-700 p-2 rounded-lg transition-colors"
                      title={isSalesItemsCollapsed ? 'Expand' : 'Collapse'}
                    >
                      {isSalesItemsCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                    </button>
                  </div>
                </div>

                {!isSalesItemsCollapsed && (
                  <>
                    <div className="overflow-x-auto custom-scrollbar">
                      <table
                        className="w-full text-left text-xs text-slate-600"
                        style={{ tableLayout: 'fixed', minWidth: 1000 }}
                      >
                        <colgroup>
                          <col style={{ width: '12%' }} />
                          <col style={{ width: '12%' }} />
                          <col style={{ width: '15%' }} />
                          <col style={{ width: '6%' }} />
                          <col style={{ width: '14%' }} />
                          <col style={{ width: '8%' }} />
                          <col style={{ width: '9%' }} />
                          <col style={{ width: '12%' }} />
                          <col style={{ width: '12%' }} />
                          <col style={{ width: '10%' }} />
                          <col style={{ width: '5%' }} />
                        </colgroup>
                        <thead className="bg-zinc-100 border-b border-zinc-200 uppercase font-bold text-zinc-700 tracking-wider">
                          <tr>
                            <th className="py-3 px-3 min-w-[180px] text-center">Product / Service</th>
                            <th className="py-3 px-2 min-w-[120px] text-center">COA</th>
                            <th className="py-3 px-2 min-w-[150px] text-center">Description</th>
                            <th className="py-3 px-2 w-16 text-center">Qty</th>
                            <th className="py-3 px-2 w-28 text-center">Price (₱)</th>
                            <th className="py-3 px-2 w-24 text-center">Disc (₱)</th>
                            <th className="py-3 px-2 w-20 text-center">Disc Type</th>
                            <th className="py-3 px-2 w-20 text-center">VAT %</th>
                            <th className="py-3 px-2 w-20 text-center">WHT %</th>
                            <th className="py-3 px-2 min-w-[120px] text-center">Resp. Center</th>
                            <th className="py-3 px-2 w-10 text-center"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {form.salesItems.map((item) => (
                            <tr
                              key={item.id}
                              className={item.isOther ? 'bg-gray-50/30' : ''}
                            >
                              {/* Product */}
                              <td className="py-1 px-1">
                                <SearchableDropdown
                                  disabled={isDisabled || item.isOther}
                                  placeholder={item.isOther ? '' : 'Search product...'}
                                  value={item.isOther ? '' : item.productSearch}
                                  onChange={(v) =>
                                    form.updateSalesItem(item.id, 'productSearch', v)
                                  }
                                  onSelect={(opt) => {
                                    form.updateSalesItem(item.id, 'productId', opt.value)
                                    form.updateSalesItem(
                                      item.id,
                                      'productSearch',
                                      opt.label,
                                    )
                                  }}
                                  options={form.productOptions}
                                  inputClassName={`${tableInput} ${isDisabled || item.isOther ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  emptyText={form.productError || 'No products found'}
                                  dropdownFooter={
                                    !isDisabled && !item.isOther ? (
                                      <button
                                        onPointerDown={(e) => {
                                          e.preventDefault()
                                        }}
                                        onMouseDown={(e) => {
                                          e.preventDefault()
                                        }}
                                        onClick={() => openProductModal()}
                                        className="flex items-center justify-center gap-2 w-full px-3 py-2 bg-red-600 hover:bg-red-700 text-white text-[11px] font-black rounded-lg transition-colors"
                                      >
                                        <Plus size={14} />
                                        Add Product
                                      </button>
                                    ) : null
                                  }
                                />
                              </td>
                              {/* COA */}
                              <td className="py-1 px-1">
                                <SearchableDropdown
                                  disabled={isDisabled}
                                  placeholder="Search account..."
                                  value={item.coaSearch}
                                  onChange={(v) =>
                                    form.updateSalesItem(item.id, 'coaSearch', v)
                                  }
                                  onSelect={(opt) => {
                                    form.updateSalesItem(item.id, 'coa', opt.value)
                                    form.updateSalesItem(item.id, 'coaSearch', opt.label)
                                  }}
                                  options={form.coaOptions}
                                  inputClassName={`${tableInput} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  emptyText="No accounts found"
                                />
                              </td>
                              {/* Description */}
                              <td className="py-1 px-1">
                                <input
                                  disabled={isDisabled}
                                  className={`${tableInput} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  placeholder="Details..."
                                  value={item.description}
                                  onChange={(e) =>
                                    form.updateSalesItem(
                                      item.id,
                                      'description',
                                      e.target.value,
                                    )
                                  }
                                />
                              </td>
                              {/* Qty */}
                              <td className="py-1 px-1">
                                <input
                                  disabled={isDisabled || item.isOther}
                                  type="number"
                                  min="0"
                                  className={`${tableInput} ${isDisabled || item.isOther ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  placeholder={item.isOther ? '' : '1'}
                                  value={item.isOther ? '' : item.qty || ''}
                                  onChange={(e) =>
                                    form.updateSalesItem(
                                      item.id,
                                      'qty',
                                      e.target.value === ''
                                        ? ''
                                        : parseFloat(e.target.value) || 0,
                                    )
                                  }
                                />
                              </td>
                              {/* Price */}
                              <td className="py-1 px-1">
                                <div className="flex items-center gap-1">
                                  <input
                                    disabled={isDisabled}
                                    className={`${tableInput + ' font-black w-28'} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                    type="text"
                                    placeholder="0.00"
                                    inputMode="decimal"
                                    value={formatPriceDisplay(item.price)}
                                    onChange={(e) => {
                                      const parsed = parsePriceInput(e.target.value)
                                      form.updateSalesItem(item.id, 'price', parsed)
                                    }}
                                  />
                                  <select
                                    disabled={isDisabled}
                                    value={item.vatType || 'VAT-EX'}
                                    onChange={(e) => form.updateSalesItem(item.id, 'vatType', e.target.value)}
                                    className={`text-[10px] font-bold px-1 py-1 rounded border ${isDisabled ? 'bg-gray-100 text-gray-400 cursor-not-allowed border-gray-300' : 'bg-white border-gray-200 text-black focus:ring-1 focus:ring-red-500'} outline-none`}
                                  >
                                    <option value="VAT-EX">EX</option>
                                    <option value="VAT-INC">INC</option>
                                  </select>
                                </div>
                              </td>
                              {/* Discount */}
                              <td className="py-1 px-1">
                                <div className="relative">
                                  <input
                                    disabled={isDisabled}
                                    className={`${pctInput + ' font-black'} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                    type="number"
                                    min="0"
                                    max={
                                      item.discountType === 'PERCENT' ? '100' : '999999'
                                    }
                                    step="0.01"
                                    placeholder="0"
                                    value={item.discount || ''}
                                    onChange={(e) =>
                                      form.updateSalesItem(
                                        item.id,
                                        'discount',
                                        e.target.value === ''
                                          ? ''
                                          : parseFloat(e.target.value) || 0,
                                      )
                                    }
                                  />
                                  <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-gray-400 font-black pointer-events-none">
                                    {item.discountType === 'PERCENT' ? '%' : '₱'}
                                  </span>
                                </div>
                              </td>
                              {/* Discount Type */}
                              <td className="py-1 px-1">
                                {isDisabled ? (
                                  <div
                                    className={`${tableInput} text-black py-1.5 text-center`}
                                  >
                                    {item.discountType === 'PERCENT'
                                      ? 'PERCENT'
                                      : 'FIXED'}
                                  </div>
                                ) : (
                                  <select
                                    value={item.discountType || 'PERCENT'}
                                    onChange={(e) =>
                                      form.updateSalesItem(
                                        item.id,
                                        'discountType',
                                        e.target.value,
                                      )
                                    }
                                    className="w-full px-2 py-1 text-[11px] font-bold border border-gray-200 rounded focus:ring-1 focus:ring-red-400 outline-none"
                                  >
                                    <option value="PERCENT">PERCENT</option>
                                    <option value="FIXED">FIXED</option>
                                  </select>
                                )}
                              </td>
                              {/* VAT */}
                              <td className="py-1 px-1">
                                {isDisabled ? (
                                  <div
                                    className={`${tableInput} text-black py-1.5 text-center`}
                                  >
                                    {item.vatSearch}
                                  </div>
                                ) : (
                                  <SearchableDropdown
                                    placeholder="VAT Rate"
                                    value={item.vatSearch}
                                    onChange={(v) =>
                                      form.updateSalesItem(item.id, 'vatSearch', v)
                                    }
                                    onFocus={form.loadVatOnDemand}
                                    onSelect={(opt) => {
                                      form.updateSalesItem(item.id, 'vat', opt.value)
                                      form.updateSalesItem(
                                        item.id,
                                        'vatSearch',
                                        opt.label,
                                      )
                                      form.updateSalesItem(item.id, 'vatRate', opt.rate)
                                    }}
                                    options={form.vatOptions}
                                    inputClassName={`${pctInput + ' font-black text-red-600'}`}
                                    emptyText={form.vatError || 'No VAT rates found'}
                                    disabled={form.vatLoading}
                                  />
                                )}
                              </td>
                              {/* WHT */}
                              <td className="py-1 px-1">
                                {isDisabled ? (
                                  <div
                                    className={`${tableInput} text-black py-1.5 text-center`}
                                  >
                                    {item.whtSearch}
                                  </div>
                                ) : (
                                  <SearchableDropdown
                                    placeholder="WHT Rate"
                                    value={item.whtSearch}
                                    onChange={(v) =>
                                      form.updateSalesItem(item.id, 'whtSearch', v)
                                    }
                                    onFocus={form.loadWhtOnDemand}
                                    onSelect={(opt) => {
                                      form.updateSalesItem(item.id, 'wht', opt.value)
                                      form.updateSalesItem(
                                        item.id,
                                        'whtSearch',
                                        opt.label,
                                      )
                                      form.updateSalesItem(item.id, 'whtRate', opt.rate)
                                    }}
                                    options={form.whtOptions}
                                    inputClassName={`${pctInput + ' font-black text-blue-600'}`}
                                    emptyText={form.whtError || 'No WHT rates found'}
                                    disabled={form.whtLoading}
                                  />
                                )}
                              </td>
                              {/* Responsibility Center */}
                              <td className="py-1 px-1">
                                <SearchableDropdown
                                  disabled={isDisabled}
                                  placeholder="Select"
                                  value={item.responsibilityCenter}
                                  onChange={(v) =>
                                    form.updateSalesItem(
                                      item.id,
                                      'responsibilityCenter',
                                      v,
                                    )
                                  }
                                  onSelect={(opt) =>
                                    form.updateSalesItem(
                                      item.id,
                                      'responsibilityCenter',
                                      opt.value,
                                    )
                                  }
                                  options={responsibilityCenterOptions}
                                  inputClassName={`${tableInput} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  emptyText={
                                    responsibilityCentersError ||
                                    'No responsibility centers found'
                                  }
                                />
                              </td>
                              {/* Delete */}
                              <td className="py-1 px-1 text-center">
                                {!isDisabled && (
                                  <button
                                    onClick={() => form.removeSalesItem(item.id)}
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
                    {!isDisabled && (
                      <div className="p-4 bg-zinc-50 border-t border-zinc-200 flex items-center justify-between">
                        <div className="flex gap-2">
                          <button
                            onClick={() =>
                              form.addSalesItem(false, bulkResponsibilityCenter)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-500 border-dashed text-xs font-bold rounded-lg text-red-600 bg-red-50 hover:bg-red-100 transition-colors"
                          >
                            <Plus size={12} /> Add Product / Service
                          </button>
                          <button
                            onClick={() =>
                              form.addSalesItem(true, bulkResponsibilityCenter)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-300 text-xs font-semibold rounded-lg text-zinc-700 bg-white hover:bg-zinc-100 transition-colors"
                          >
                            <Plus size={12} /> Add Service Line
                          </button>
                        </div>
                        <span className="text-xs text-zinc-500 font-medium">
                          {form.salesItems.length} {form.salesItems.length === 1 ? 'item' : 'items'} added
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
                      <h2 className="text-base font-bold tracking-tight">Journal Entries</h2>
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-zinc-800 text-zinc-100 border border-zinc-700`}>
                        {(() => {
                          const totalDebit = form.journalEntries.reduce(
                            (s, e) => s + (parseFloat(e.debit) || 0),
                            0,
                          )
                          const totalCredit = form.journalEntries.reduce(
                            (s, e) => s + (parseFloat(e.credit) || 0),
                            0,
                          )
                          return Math.abs(totalDebit - totalCredit) < 0.01 ? 'Balanced' : 'Unbalanced'
                        })()}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsJournalEntriesCollapsed(!isJournalEntriesCollapsed)}
                    className="text-white bg-red-600 hover:bg-red-700 p-2 rounded-lg transition-colors"
                    title={isJournalEntriesCollapsed ? 'Expand' : 'Collapse'}
                  >
                    {isJournalEntriesCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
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
                            <th className="py-2.5 px-3 text-center">Chart of Account</th>
                            <th className="py-2.5 px-3 text-center w-32">Debit (₱)</th>
                            <th className="py-2.5 px-3 text-center w-32">Credit (₱)</th>
                            <th className="py-2.5 px-3 text-center">Responsibility Center</th>
                            <th className="py-2.5 px-3 w-10 text-center"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200">
                          {form.journalEntries.map((entry) => (
                            <tr key={entry.id}>
                              <td className="py-2 px-3 text-center">
                                <SearchableDropdown
                                  disabled={isDisabled}
                                  placeholder="Search account..."
                                  value={entry.accountSearch}
                                  onChange={(v) =>
                                    form.updateJournalEntry(entry.id, 'accountSearch', v)
                                  }
                                  onSelect={(opt) => {
                                    form.updateJournalEntry(
                                      entry.id,
                                      'account',
                                      opt.value,
                                    )
                                    form.updateJournalEntry(
                                      entry.id,
                                      'accountSearch',
                                      opt.label,
                                    )
                                  }}
                                  options={form.coaOptions}
                                  inputClassName={`${tableInput} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  emptyText="No accounts found"
                                />
                              </td>
                              <td className="py-2 px-3 text-center font-mono">
                                <input
                                  disabled={isDisabled}
                                  className={`${tableInput + ' font-black text-center'} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  placeholder="0.00"
                                  type="text"
                                  inputMode="decimal"
                                  value={formatPriceDisplay(entry.debit ?? '')}
                                  onChange={(e) => {
                                    form.updateJournalEntry(
                                      entry.id,
                                      'debit',
                                      parsePriceInput(e.target.value),
                                    )
                                  }}
                                />
                              </td>
                              <td className="py-2 px-3 text-center font-mono">
                                <input
                                  disabled={isDisabled}
                                  className={`${tableInput + ' font-black text-center text-red-600'} ${isDisabled ? 'bg-transparent text-gray-200 cursor-not-allowed' : ''}`}
                                  placeholder="0.00"
                                  type="text"
                                  inputMode="decimal"
                                  value={formatPriceDisplay(entry.credit ?? '')}
                                  onChange={(e) => {
                                    form.updateJournalEntry(
                                      entry.id,
                                      'credit',
                                      parsePriceInput(e.target.value),
                                    )
                                  }}
                                />
                              </td>
                              <td className="py-2 px-3 text-center">
                                <SearchableDropdown
                                  disabled={isDisabled}
                                  placeholder="Select"
                                  value={entry.center}
                                  onChange={(v) =>
                                    form.updateJournalEntry(entry.id, 'center', v)
                                  }
                                  onSelect={(opt) =>
                                    form.updateJournalEntry(
                                      entry.id,
                                      'center',
                                      opt.value,
                                    )
                                  }
                                  options={
                                    form.responsibilityCenterOptions ||
                                    responsibilityCenterOptions
                                  }
                                  inputClassName={`${tableInput} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                  emptyText={
                                    form.responsibilityCentersError ||
                                    responsibilityCentersError ||
                                    'No responsibility centers found'
                                  }
                                />
                              </td>
                              <td className="py-2 px-3 text-center">
                                {!isDisabled && (
                                  <button
                                    className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors"
                                    onClick={() => form.removeJournalEntry(entry.id)}
                                  >
                                    <Trash2 size={15} className="mx-auto" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="bg-slate-50 font-semibold text-slate-900 border-t border-slate-200">
                          {(() => {
                            const totalDebit = form.journalEntries.reduce(
                              (s, e) => s + (parseFloat(e.debit) || 0),
                              0,
                            )
                            const totalCredit = form.journalEntries.reduce(
                              (s, e) => s + (parseFloat(e.credit) || 0),
                              0,
                            )
                            return (
                              <tr>
                                <td className="py-2.5 px-3 text-center text-xs font-bold">Total Ledger Balance:</td>
                                <td className="py-2.5 px-3 text-center font-mono text-emerald-700 text-xs font-bold">{fmt(totalDebit)}</td>
                                <td className="py-2.5 px-3 text-center font-mono text-emerald-700 text-xs font-bold">{fmt(totalCredit)}</td>
                                <td />
                                <td />
                              </tr>
                            )
                          })()}
                        </tfoot>
                      </table>
                    </div>
                    {!isDisabled && (
                      <div className="p-4 bg-zinc-50 border-t border-zinc-200 flex items-center justify-between">
                        <button
                          onClick={() => form.addJournalEntry(bulkResponsibilityCenter)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-500 border-dashed text-xs font-bold rounded-lg text-red-600 bg-red-50 hover:bg-red-100 transition-colors"
                        >
                          <Plus size={12} /> Add Ledger Row
                        </button>
                        <span className="text-xs text-zinc-500 font-medium">{form.journalEntries.length} {form.journalEntries.length === 1 ? 'entry' : 'entries'}</span>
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
                      <h2 className="text-sm font-bold tracking-tight">Attachments</h2>
                    </div>
                    <span className="text-xs text-zinc-400 font-medium">{form.attachments.length} {form.attachments.length === 1 ? 'File' : 'Files'}</span>
                  </div>
                  <div className="p-4">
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
                            {[
                              'File Name',
                              'File',
                              'Remarks',
                              'Uploaded By',
                              '',
                            ].map((h, i) => (
                              <th
                                key={i}
                                className="pb-3 text-[12px] font-black uppercase text-gray-900 tracking-tighter text-center px-1"
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200">
                          {form.attachmentsLoading ? (
                            <tr>
                              <td colSpan="5" className="py-8">
                                <div className="flex flex-col items-center justify-center gap-3">
                                  <div className="w-8 h-8 border-4 border-gray-200 border-t-red-600 rounded-full animate-spin"></div>
                                  <span className="text-xs text-gray-500 font-medium">Loading attachments...</span>
                                </div>
                              </td>
                            </tr>
                          ) : form.attachments.length === 0 ? (
                            <tr>
                              <td colSpan="5" className="py-6">
                                <span className="text-gray-400 text-xs italic">No attachments yet</span>
                              </td>
                            </tr>
                          ) : (
                            form.attachments.map((file) => (
                              <tr key={file.id}>
                                <td className="py-2 px-1">
                                  <input
                                    disabled={isDisabled}
                                    className={`${tableInput} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                    placeholder="e.g. Invoice_Scan"
                                    value={file.fileName}
                                    onChange={(e) =>
                                      form.updateAttachment(
                                        file.id,
                                        'fileName',
                                        e.target.value,
                                      )
                                    }
                                  />
                                </td>
                                <td className="py-2 px-1">
                                  {isDisabled ? (
                                    <div
                                      className={`${tableInput} text-black cursor-not-allowed flex items-center justify-center`}
                                    >
                                      {file.file &&
                                        typeof file.file === 'string' &&
                                        file.file.startsWith('data:image/') ? (
                                        <>
                                          <img
                                            src={file.file}
                                            alt={file.fileName || 'Attachment'}
                                            className="max-h-16 max-w-full object-contain cursor-pointer hover:scale-105 transition-transform"
                                            onClick={() =>
                                              form.setImageModal({
                                                isOpen: true,
                                                imageSrc: file.file,
                                              })
                                            }
                                            title="Click to view full size"
                                          />
                                        </>
                                      ) : file.file && typeof file.file === 'string' ? (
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
                                        form.handleFileChange(file.id, e.target.files[0])
                                      }
                                    />
                                  )}
                                </td>
                                <td className="py-2 px-1">
                                  <input
                                    disabled={isDisabled}
                                    className={`${tableInput} ${isDisabled ? 'bg-transparent text-black cursor-not-allowed' : ''}`}
                                    placeholder="Add note..."
                                    value={file.remarks}
                                    onChange={(e) =>
                                      form.updateAttachment(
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
                                  {!isDisabled && (
                                    <button
                                      onClick={() => form.removeAttachment(file.id)}
                                      className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors"
                                    >
                                      <Trash2 size={15} />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                    {!isDisabled && (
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
                      <h2 className="text-sm font-bold tracking-tight">Remarks & Internal Notes</h2>
                    </div>
                  </div>
                  <div className="p-4">
                    <textarea
                      disabled={isDisabled}
                      rows={4}
                      placeholder="Enter justification or internal notes here..."
                      value={form.remarks}
                      onChange={(e) => form.setRemarks(e.target.value)}
                      className={`w-full border border-slate-200 rounded-lg p-2.5 text-xs text-slate-800 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none ${isDisabled ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''}`}
                    />
                  </div>
                </section>
              </div>
            </motion.div>
          </main>
        </div>

        {/* Image Preview Modal */}
        {form.imageModal.isOpen && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-8 bg-black/90 backdrop-blur-sm animate-in fade-in duration-300"
            onClick={() => form.setImageModal({ isOpen: false, imageSrc: '' })}
          >
            <button
              onClick={(e) => {
                e.stopPropagation()
                form.setImageModal({ isOpen: false, imageSrc: '' })
              }}
              className="absolute top-6 right-6 text-white hover:text-red-500 transition-colors"
            >
              <ArrowLeft size={32} />
            </button>
            <img
              src={form.imageModal.imageSrc}
              alt="Preview"
              className="max-w-full max-h-full rounded-2xl shadow-2xl border-4 border-white/10 p-2 scale-in animate-in zoom-in-95 duration-300"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────
function TableSection({
  title,
  icon,
  children,
  defaultCollapsed = false,
  headerActions = null,
}) {
  const [isCollapsed, setIsCollapsed] = useState(defaultCollapsed)
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 bg-red-50 text-red-600 rounded-lg">{icon}</div>
          <h2 className="text-[15px] font-black uppercase tracking-[1px] text-black">
            {title}
          </h2>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {headerActions && (
            <div className="w-[220px] sm:w-[260px]">{headerActions}</div>
          )}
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
  badgeColor = "text-zinc-400",
  valuePrefix = "",
  textColor = "text-zinc-900",
  containerClassName = "py-1 border-b border-zinc-500",
  isNested = false,
}) => {
  const strVal = String(value || "");

  const getValueFontSize = (len) => {
    if (len > 24) return "text-xs";
    if (len > 18) return "text-sm";
    return "text-sm sm:text-base";
  };

  return (
    <div
      className={`flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 w-full min-w-0 ${containerClassName}`}
    >
      {/* Label & Badge */}
      <div className="flex items-center gap-1 min-w-max">
        <span
          className={`font-bold text-zinc-800 ${isNested ? "text-xs" : "text-sm"
            }`}
        >
          {label}
        </span>
        {badge && (
          <span className={`text-xs font-bold ${badgeColor}`}>{badge}</span>
        )}
      </div>

      {/* Value */}
      <div className="flex-1 flex justify-end min-w-max text-right">
        <span
          className={`font-extrabold font-mono tracking-tight whitespace-nowrap ml-auto ${textColor} ${getValueFontSize(
            strVal.length
          )}`}
        >
          {valuePrefix && <span className="mr-0.5">{valuePrefix}</span>}
          <span className="text-emerald-600 font-extrabold mr-1">₱</span>
          <span>{strVal}</span>
        </span>
      </div>
    </div>
  );
};

const TotalHeroAmount = ({ value, fmt }) => {
  const formattedVal = fmt(value);
  const len = String(formattedVal || "").length;

  const getHeroFontSize = (charCount) => {
    if (charCount > 25) return "text-sm";
    if (charCount > 18) return "text-base";
    if (charCount > 12) return "text-xl";
    return "text-2xl";
  };

  return (
    <div
      className={`font-black font-mono text-white tracking-tight drop-shadow-sm text-right whitespace-nowrap overflow-hidden transition-all duration-150 ${getHeroFontSize(
        len
      )}`}
    >
      <span className="text-emerald-300 mr-1">₱</span>
      <span>{formattedVal}</span>
    </div>
  );
};
