import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { Product } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { Modal } from '../common/Modal';
import {
  Package,
  Search,
  Plus,
  Tag,
  Building2,
  Phone,
  Barcode,
  Info,
  ExternalLink,
  ShieldCheck
} from 'lucide-react';

export const ProductsPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  useEffect(() => {
    async function loadProducts() {
      setIsLoading(true);
      try {
        const list = await dataService.getProducts();
        setProducts(list);
      } catch (err) {
        console.error('Failed to load products:', err);
      } finally {
        setIsLoading(false);
      }
    }
    loadProducts();
  }, []);

  const filtered = products.filter(p => {
    const q = searchQuery.toLowerCase();
    return (
      p.product_name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      p.barcode.includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  });

  return (
    <div id="products-catalog-page" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Packaged Commodities Catalog</h1>
          <p className="text-xs text-slate-500">
            Registered master database for pre-packaged commodities and statutory label declarations
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-mono bg-slate-200 text-slate-700 px-2.5 py-1 rounded">
            {products.length} Commodities Registered
          </span>
        </div>
      </div>

      {/* Demo Warning Notice */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-slate-500 flex-shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-slate-900">DEMO DATA IDENTIFICATION:</span>
          <p className="text-slate-600 mt-0.5 leading-relaxed">
            Initial catalog entries demonstrate Coca-Cola carbonated soft drinks under Legal Metrology (Packaged Commodities) Rules, 2011. Entries marked <strong className="font-mono bg-slate-200 px-1 py-0.5 rounded">DEMO DATA</strong> serve as testing baselines for label OCR and rules validation.
          </p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products by brand (Coca-Cola), category, or GTIN barcode..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99] focus:border-[#004a99]"
          />
        </div>
      </div>

      {/* Products Grid */}
      {isLoading ? (
        <LoadingSpinner message="Loading commodity catalog..." />
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded p-12 text-center text-slate-500 text-xs">
          No packaged commodities match your search criteria.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((prod) => (
            <div
              key={prod.id}
              className="bg-white border border-slate-200 rounded p-5 shadow-xs flex flex-col justify-between hover:border-[#004a99]/40 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#004a99]">
                    {prod.category}
                  </span>
                  <StatusBadge status={prod.verification_status} size="sm" />
                </div>

                <h3 className="text-sm font-bold text-slate-900 leading-snug">
                  {prod.product_name}
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-1">
                  Brand: <span className="text-slate-700 font-semibold">{prod.brand}</span>
                </p>

                {/* Core Declarations Snapshot */}
                <div className="mt-3.5 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Net Quantity:</span>
                    <span className="font-semibold text-slate-900">{prod.net_quantity} {prod.unit}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Retail MRP:</span>
                    <span className="font-semibold text-slate-900">₹{prod.mrp.toFixed(2)} (all taxes)</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Barcode / GTIN:</span>
                    <span className="font-mono text-slate-800">{prod.barcode}</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[10px] text-slate-400 font-mono">v{prod.label_version}</span>
                <button
                  type="button"
                  onClick={() => setSelectedProduct(prod)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#004a99] hover:text-[#003d80] hover:underline"
                >
                  <span>Full Specification</span>
                  <ExternalLink className="w-3 h-3 text-[#004a99]" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Product Specification Modal */}
      {selectedProduct && (
        <Modal
          isOpen={Boolean(selectedProduct)}
          onClose={() => setSelectedProduct(null)}
          title={selectedProduct.product_name}
          subtitle={`GTIN: ${selectedProduct.barcode} • Registered Master Record`}
          maxWidth="2xl"
        >
          <div className="space-y-4 text-xs text-slate-800">
            <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded">
              <div>
                <span className="text-slate-500 block text-[11px]">Commodity Category</span>
                <span className="font-semibold text-slate-900">{selectedProduct.category} → {selectedProduct.subcategory}</span>
              </div>
              <StatusBadge status={selectedProduct.verification_status} size="sm" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-white border border-slate-200 rounded">
                <span className="text-slate-500 block text-[11px]">Statutory Net Quantity</span>
                <span className="font-bold text-slate-900 text-sm">{selectedProduct.net_quantity} {selectedProduct.unit}</span>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded">
                <span className="text-slate-500 block text-[11px]">Maximum Retail Price (MRP)</span>
                <span className="font-bold text-slate-900 text-sm">₹{selectedProduct.mrp.toFixed(2)} (incl. of all taxes)</span>
              </div>
            </div>

            <div className="p-3 bg-white border border-slate-200 rounded space-y-2">
              <div>
                <span className="text-slate-500 block text-[11px]">Registered Manufacturer / Bottler</span>
                <span className="font-semibold text-slate-900">{selectedProduct.manufacturer}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Registered Address</span>
                <p className="text-slate-700">{selectedProduct.manufacturer_address}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-white border border-slate-200 rounded">
                <span className="text-slate-500 block text-[11px]">Country of Origin</span>
                <span className="font-semibold text-slate-900">{selectedProduct.country_of_origin}</span>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded">
                <span className="text-slate-500 block text-[11px]">Label Version ID</span>
                <span className="font-mono text-slate-900">{selectedProduct.label_version}</span>
              </div>
            </div>

            <div className="p-3 bg-white border border-slate-200 rounded">
              <span className="text-slate-500 block text-[11px]">Consumer Grievance / Helpline Information</span>
              <p className="font-medium text-slate-800">{selectedProduct.consumer_care}</p>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#004a99] hover:bg-[#003d80] active:bg-[#002b5c] rounded shadow-xs"
              >
                Close Specification
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
