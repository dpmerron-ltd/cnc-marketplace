import { useEffect, useRef, useState } from 'react'
import { Printer, X } from 'lucide-react'
import { jobApiRequest } from '../storage/jobsApi'
import type { ShopifyOrder, ShopifyOrderDetail } from '../orders/types'
import { orderDelivery, printOrderNumberLabel, type OrderDelivery } from '../orders/orderNumberLabel'

export function OrderNumberLabelDialog({ userId, orderId, onClose }: { userId: string; orderId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [order, setOrder] = useState<ShopifyOrder>()
  const [method, setMethod] = useState<OrderDelivery | ''>('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    const abort = new AbortController()
    void (async () => {
      try {
        const result: ShopifyOrderDetail = await (await jobApiRequest(`/shopify/orders/${orderId}`, userId, { signal: abort.signal })).json()
        if (abort.signal.aborted) return
        if (result.order.id !== `gid://shopify/Order/${orderId}`) throw new Error('Unexpected order received. Please retry.')
        setOrder(result.order); setMethod(orderDelivery(result.order))
      } catch (e) { if (!abort.signal.aborted) setError((e as Error).message) }
    })()
    return () => abort.abort()
  }, [userId, orderId, retry])
  return <dialog ref={dialog} className="order-sheet-dialog" aria-labelledby="order-label-title" onCancel={onClose}>
    <div className="queue-heading"><h3 id="order-label-title">Print order number label</h3><button type="button" className="icon-button" aria-label="Close label" onClick={onClose}><X size={18} /></button></div>
    {error && <div role="alert"><p>{error}</p>{!order && <button type="button" onClick={() => { setError(''); setRetry(v => v + 1) }}>Retry</button>}</div>}
    {!order && !error && <p role="status">Loading order...</p>}
    {order && <>
      <p>Shipping method: {order.shippingLines?.nodes.filter(line => !line.isRemoved).map(line => line.title).join(', ') || 'Not supplied'}</p>
      <label className="order-label-method">Label type<select value={method} onChange={e => setMethod(e.target.value as OrderDelivery | '')}><option value="">Choose collection or delivery</option><option value="COLLECTION">Collection</option><option value="DELIVERY">Delivery</option></select></label>
      <div className="order-number-label-preview" aria-label="Label preview"><strong>{order.name}</strong><span>{method || 'Choose label type'}</span></div>
      <p>6 × 4 inch label. Print at 100% / actual size, with margins and headers/footers off.</p>
      <button type="button" className="icon-text-button" disabled={!method} onClick={() => { try { setError(''); if (method) printOrderNumberLabel(order.name, method) } catch (e) { setError((e as Error).message) } }}><Printer size={16} /> Print label</button>
    </>}
  </dialog>
}
