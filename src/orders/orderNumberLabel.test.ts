import { afterEach, expect, it, vi } from 'vitest'
import { orderDelivery, printOrderNumberLabel } from './orderNumberLabel'
import type { ShopifyOrder } from './types'
const order = (titles: string[], extra = {}) => ({ shippingLines: { nodes: titles.map(title => ({ title, code: null, deliveryCategory: null, isRemoved: false })), pageInfo: { hasNextPage: false, endCursor: null }, ...extra } }) as ShopifyOrder
afterEach(() => vi.restoreAllMocks())
it('distinguishes collection and delivery without assuming unknown or mixed methods', () => {
  expect(orderDelivery(order(['Local pickup']))).toBe('COLLECTION')
  expect(orderDelivery(order(['Collection from workshop']))).toBe('COLLECTION')
  expect(orderDelivery(order(['Standard delivery']))).toBe('DELIVERY')
  expect(orderDelivery(order(['Free shipping']))).toBe('DELIVERY')
  for (const titles of [[], ['Standard'], ['Collection', 'Delivery'], ['Pickup / delivery']]) expect(orderDelivery(order(titles))).toBe('')
  expect(orderDelivery(order(['Collection'], { pageInfo: { hasNextPage: true } }))).toBe('')
  expect(orderDelivery({} as ShopifyOrder)).toBe('')
})
it('uses shipping category and ignores removed methods', () => {
  expect(orderDelivery(order([], { nodes: [{title:'Warehouse',deliveryCategory:'pick-up',isRemoved:false},{title:'Delivery',isRemoved:true}] }))).toBe('COLLECTION')
  expect(orderDelivery(order([], { nodes: [{title:'Express',deliveryCategory:'shipping',isRemoved:false}] }))).toBe('DELIVERY')
})
it('prints only number and method on a 6 by 4 label and treats names as text', () => {
  const doc = document.implementation.createHTMLDocument(), print = vi.fn(), focus = vi.fn()
  vi.spyOn(window, 'open').mockReturnValue({ document: doc, print, focus, close: vi.fn() } as unknown as Window)
  printOrderNumberLabel('#1001<script>alert(1)</script>', 'COLLECTION')
  expect(doc.querySelector('h1')?.textContent).toBe('#1001<script>alert(1)</script>')
  expect(doc.querySelector('p')?.textContent).toBe('COLLECTION')
  expect(doc.querySelector('script')).toBeNull()
  expect(doc.querySelector('style')?.textContent).toContain('size:152.4mm 101.6mm')
  expect(print).toHaveBeenCalledOnce()
})
it('reports blocked popups', () => {
  vi.spyOn(window, 'open').mockReturnValue(null)
  expect(() => printOrderNumberLabel('#1001', 'DELIVERY')).toThrow('Allow pop-ups')
})
