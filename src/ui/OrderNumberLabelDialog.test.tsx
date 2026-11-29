import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { OrderNumberLabelDialog } from './OrderNumberLabelDialog'
import { jobApiRequest } from '../storage/jobsApi'
vi.mock('../storage/jobsApi', () => ({ jobApiRequest: vi.fn() }))
beforeEach(() => { HTMLDialogElement.prototype.showModal = function () { this.open = true } })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
function load(title?: string) {
  vi.mocked(jobApiRequest).mockResolvedValue(new Response(JSON.stringify({ order: { id: 'gid://shopify/Order/123', name: '#1001', shippingLines: { nodes: title ? [{title, code:null, deliveryCategory:null,isRemoved:false}] : [], pageInfo:{hasNextPage:false,endCursor:null} } } })))
  render(<OrderNumberLabelDialog userId="alice" orderId="123" onClose={vi.fn()} />)
}
it('requires a choice for an unknown shipping method', async () => {
  load()
  const print = await screen.findByRole('button', {name:'Print label'})
  expect((print as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(screen.getByRole('combobox'), {target:{value:'COLLECTION'}})
  expect((print as HTMLButtonElement).disabled).toBe(false)
  vi.spyOn(window, 'open').mockReturnValue(null)
  fireEvent.click(print)
  expect(screen.getByRole('alert').textContent).toContain('Allow pop-ups')
})
it('prefills known shipping methods and requests the authorized order endpoint', async () => {
  load('Local pickup')
  await screen.findByText('#1001')
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('COLLECTION')
  expect(jobApiRequest).toHaveBeenCalledWith('/shopify/orders/123','alice', expect.objectContaining({signal:expect.any(AbortSignal)}))
})
