import type { ShopifyOrder } from './types'

export type OrderDelivery = 'COLLECTION' | 'DELIVERY'

export function orderDelivery(order: ShopifyOrder): OrderDelivery | '' {
  if (!order.shippingLines || order.shippingLines.pageInfo.hasNextPage) return ''
  const methods = order.shippingLines.nodes.filter(line => !line.isRemoved).map(line => {
    const category = (line.deliveryCategory ?? '').toLowerCase().replace(/[-_]/g, ' ')
    if (['pick up', 'pickup', 'collection'].includes(category)) return 'COLLECTION'
    if (['shipping', 'delivery', 'local delivery'].includes(category)) return 'DELIVERY'
    const title = `${line.title} ${line.code ?? ''}`.toLowerCase()
    const collection = /\b(collection|collect|pick[ -]?up)\b/.test(title)
    const delivery = /\b(delivery|shipping|courier|postage)\b/.test(title)
    return collection === delivery ? '' : collection ? 'COLLECTION' : 'DELIVERY'
  })
  return methods.length && methods.every(method => method === methods[0]) ? methods[0] : ''
}

export function printOrderNumberLabel(name: string, method: OrderDelivery) {
  if (!name.trim() || !['COLLECTION', 'DELIVERY'].includes(method)) throw new Error('Choose collection or delivery before printing.')
  const popup = window.open('', '_blank')
  if (!popup) throw new Error('Allow pop-ups for this site, then try printing again.')
  try {
    const doc = popup.document
    doc.title = `${name} — ${method}`
    const style = doc.createElement('style')
    style.textContent = '@page{size:152.4mm 101.6mm;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:white;color:black}main{width:152.4mm;height:101.6mm;padding:10mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-family:Arial,sans-serif;overflow:hidden}h1{flex-shrink:0;margin:0 0 10mm;font-size:24mm;line-height:1.1;overflow-wrap:anywhere;max-width:100%}p{flex-shrink:0;margin:0;font-size:12mm;font-weight:bold;letter-spacing:1mm}'
    doc.head.append(style)
    const main = doc.createElement('main'), number = doc.createElement('h1'), delivery = doc.createElement('p')
    number.textContent = name; delivery.textContent = method
    main.append(number, delivery); doc.body.append(main)
    // Fit long order prefixes without losing any part of the order number.
    let size = 24
    while (size > 2 && (number.scrollWidth > main.clientWidth - 76 || number.offsetHeight > 180)) number.style.fontSize = `${--size}mm`
    popup.focus(); popup.print()
  } catch (error) { popup.close(); throw error }
}
