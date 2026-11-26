'use client';
import { useState, useEffect } from 'react';
import Script from 'next/script';
import { haptic } from '../../lib/haptics';

const UNIT_PRICE = Number(process.env.NEXT_PUBLIC_PRODUCT_PRICE || 0);
const PRODUCT_NAME = process.env.NEXT_PUBLIC_PRODUCT_NAME || 'Monteflour';
type ShippingRule = { shipping_fee: number; free_shipping_above: number };
const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];

declare global {
  interface Window {
    Razorpay: any;
  }
}

type CouponState = { code: string; discount_amount: number } | null;

export default function CheckoutPage() {
  const [qty, setQty] = useState(1);
  const [utm, setUtm] = useState({ utm_source: '', utm_medium: '', utm_campaign: '' });
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponState>(null);
  const [couponMsg, setCouponMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [form, setForm] = useState({
    name: '', phone: '', email: '', address1: '', address2: '', city: '', state: '', pincode: '',
  });
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
    const [confirming, setConfirming] = useState(false);
  const [razorpayReady, setRazorpayReady] = useState(false);
  const [shippingRule, setShippingRule] = useState<ShippingRule | null>({ shipping_fee: 90, free_shipping_above: 0 });

  useEffect(() => {
    fetchShippingRate('');
    const params = new URLSearchParams(window.location.search);
    const captured = {
      utm_source: params.get('utm_source') || '',
      utm_medium: params.get('utm_medium') || '',
      utm_campaign: params.get('utm_campaign') || '',
    };
    if (captured.utm_source || captured.utm_campaign) {
      sessionStorage.setItem('mf_utm', JSON.stringify(captured));
    }
    const stored = sessionStorage.getItem('mf_utm');
    if (stored) setUtm(JSON.parse(stored));
  }, []);

  useEffect(() => { if (error) haptic('error'); }, [error]);

  const subtotal = UNIT_PRICE * qty;
  const discount = appliedCoupon ? Math.min(appliedCoupon.discount_amount, subtotal) : 0;
  const afterDiscount = subtotal - discount;
  const shippingFee = shippingRule?.shipping_fee ?? 0;
  const freeShippingAbove = shippingRule?.free_shipping_above ?? 0;
  const shipping = freeShippingAbove > 0 && afterDiscount >= freeShippingAbove ? 0 : shippingFee;
  const total = afterDiscount + shipping;
  const fmt = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  async function applyCoupon(code: string) {
    if (!code) return;
    try {
      const res = await fetch('/api/apply-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal }),
      });
      const data = await res.json();
      if (data.valid) {
        haptic('success');
        setAppliedCoupon({ code: data.code, discount_amount: data.discount_amount });
        setCouponMsg({ text: data.message, ok: true });
      } else {
        haptic('error');
        setAppliedCoupon(null);
        setCouponMsg({ text: data.message, ok: false });
      }
    } catch {
      setCouponMsg({ text: 'Could not validate coupon. Try again.', ok: false });
    }
  }
    async function fetchShippingRate(state: string) {
    try {
      const res = await fetch('/api/shipping-rate?state=' + encodeURIComponent(state || 'ALL'));
      const data = await res.json();
      setShippingRule({ shipping_fee: data.shipping_fee, free_shipping_above: data.free_shipping_above });
    } catch {
      setShippingRule(null);
    }
  }

  function changeQty(delta: number) {
    haptic('light');
    setQty((q) => Math.max(1, q + delta));
    if (appliedCoupon) {
      setAppliedCoupon(null);
      setCouponMsg({ text: 'Quantity changed — please reapply your coupon.', ok: false });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    haptic('medium');

    if (!razorpayReady || typeof window.Razorpay === 'undefined') {
      setError('Payment is still loading — please wait a couple of seconds and try again.');
      return;
    }

    setPaying(true);

    try {
      const res = await fetch('/api/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, quantity: qty, coupon_code: appliedCoupon?.code || '', ...utm }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Something went wrong. Please check your details.');
        setPaying(false);
        return;
      }

      const options = {
        key: data.key_id,
        amount: data.amount,
        currency: data.currency,
        name: 'Monteflour',
        description: 'Order payment',
        order_id: data.razorpay_order_id,
        prefill: { name: data.name, email: data.email, contact: data.phone },
        theme: { color: '#1B3A5C' },
        handler: async function (response: any) {
          setConfirming(true);
          try {
            const verifyRes = await fetch('/api/verify-payment', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(response),
            });
            const verifyData = await verifyRes.json();
            if (verifyData.success) {
              haptic('success');
              window.location.href = '/order-success?order=' + encodeURIComponent(verifyData.order_number);
            } else {
              setConfirming(false);
              setError('Payment could not be verified. If money was deducted, contact help@monteflour.com.');
            }
          } catch {
            setConfirming(false);
            setError('Could not confirm your payment. If money was deducted, contact help@monteflour.com.');
          }
        },
        modal: {
          ondismiss: function () {
            setPaying(false);
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
      setPaying(false);
    } catch {
      setError('Network error. Please try again.');
      setPaying(false);
    }
  }

  return (
    <>
      {confirming && (
        <div className="confirm-overlay" role="alert" aria-live="assertive">
          <div className="confirm-box">
            <div className="confirm-spinner" />
            <h2>Confirming your payment</h2>
            <p>Please don&apos;t close, refresh or go back.</p>
            <p className="confirm-sub">This takes a few seconds. Your order will be placed automatically.</p>
          </div>
        </div>
      )}
      <Script
        src="https://checkout.razorpay.com/v1/checkout.js"
        strategy="afterInteractive"
        onLoad={() => setRazorpayReady(true)}
      />
      <div className="topbar">
        <a href="https://monteflour.com"><img src="/logo.svg" alt="Monteflour" className="topbar-logo" /></a>
        <a href="/track-order" className="topbar-track-link">Track Order</a>
      </div>
      <div className="wrap">
        <div>
          <h1>Order Summary</h1>
          <div className="card">
            <div className="product-row">
              <div className="product-thumb">
                <img src="/product.jpg" alt={PRODUCT_NAME} />
              </div>
              <div>
                <div className="product-name">{PRODUCT_NAME}</div>
                <div className="product-sub">{fmt(UNIT_PRICE)} per box</div>
                <div className="qty-control">
                  <button type="button" className="qty-btn" onClick={() => changeQty(-1)}>−</button>
                  <span className="qty-val">{qty}</span>
                  <button type="button" className="qty-btn" onClick={() => changeQty(1)}>+</button>
                </div>
              </div>
            </div>

            <div className="coupon-row">
              <input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Coupon code"
              />
              <button type="button" onClick={() => { haptic('light'); applyCoupon(couponInput); }}>Apply</button>
            </div>
            {couponMsg && <div className={`coupon-msg ${couponMsg.ok ? 'ok' : 'err'}`}>{couponMsg.text}</div>}

            <div className="totals-row"><span>Subtotal</span><span key={subtotal} className="price-flash">{fmt(subtotal)}</span></div>
            <div className="totals-row"><span>Shipping</span><span key={shipping} className="price-flash">{shipping === 0 ? 'FREE' : fmt(shipping)}</span></div>
            {discount > 0 && (
              <div className="totals-row discount"><span>Discount</span><span key={discount} className="price-flash">−{fmt(discount)}</span></div>
            )}
            <div className="totals-row grand"><span>Total</span><span key={total} className="price-flash">{fmt(total)}</span></div>
          </div>
        </div>

        <div>
          <h1>Delivery Details</h1>
          <div className="card">
            {error && <div className="form-error">{error}</div>}
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Full Name</label>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="form-row-2">
                <div className="form-group">
                  <label>Phone Number</label>
                  <input required maxLength={10} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
                <div className="form-group">
                  <label>Email</label>
                  <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </div>
              </div>
              <div className="form-group">
                <label>Address Line 1</label>
                <input required value={form.address1} onChange={(e) => setForm({ ...form, address1: e.target.value })} />
              </div>
              <div className="form-group">
                <label>Address Line 2 (optional)</label>
                <input value={form.address2} onChange={(e) => setForm({ ...form, address2: e.target.value })} />
              </div>
              <div className="form-row-2">
                <div className="form-group">
                  <label>City</label>
                  <input required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                </div>
                <div className="form-group">
                  <label>State</label>
                  <select required value={form.state} onChange={(e) => { setForm({ ...form, state: e.target.value }); fetchShippingRate(e.target.value); }}>
                    <option value="" disabled>Select state</option>
                    {INDIAN_STATES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="form-group">
                <label>Pincode</label>
                <input required maxLength={6} value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
              </div>

              <button type="submit" className="pay-btn" disabled={paying || !razorpayReady}>
                {paying ? 'Processing...' : razorpayReady ? 'Pay & Place Order' : 'Loading payment gateway...'}
              </button>
              <div className="secure-note">🔒 Secure payment powered by Razorpay</div>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
