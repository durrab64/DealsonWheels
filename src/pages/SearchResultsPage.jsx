import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import SafeImage from '../components/SafeImage';
import { getImageDims } from '../utils/imageDims';
import { useManagedProducts } from '../hooks/useManagedProducts';
import { searchProducts } from '../data/productSearch';
import { formatMoney, createMoney } from '../data/money';
import './SearchResultsPage.css';

const PAGE_SIZE = 24;

const SORT_OPTIONS = [
    { id: 'relevance', label: 'Relevance' },
    { id: 'price-asc', label: 'Price: low to high' },
    { id: 'price-desc', label: 'Price: high to low' },
    { id: 'name-asc', label: 'Name: A-Z' },
];

const priceOf = (item) => (Number.isSafeInteger(item.price) ? item.price : 0);

/**
 * Full product search results.
 *
 * The navbar dropdown stays capped at 20; this page shows every matching
 * product with category filtering, sorting and "Load more" pagination.
 */
const SearchResultsPage = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const q = searchParams.get('q') || '';
    const { managedProducts, managedLoading } = useManagedProducts();

    const [category, setCategory] = useState('all');
    const [sort, setSort] = useState('relevance');

    const allResults = useMemo(
        () => searchProducts(q, { managedProducts }),
        [q, managedProducts]
    );

    const categories = useMemo(() => {
        const map = new Map();
        for (const result of allResults) {
            map.set(result.categoryType, result.categoryTitle || result.categoryType);
        }
        return [...map.entries()];
    }, [allResults]);

    const filteredResults = useMemo(() => {
        let list =
            category === 'all'
                ? [...allResults]
                : allResults.filter((result) => result.categoryType === category);
        if (sort === 'price-asc') list.sort((a, b) => priceOf(a) - priceOf(b));
        else if (sort === 'price-desc') list.sort((a, b) => priceOf(b) - priceOf(a));
        else if (sort === 'name-asc') list.sort((a, b) => a.name.localeCompare(b.name));
        return list;
    }, [allResults, category, sort]);

    // Load-more state resets whenever the query, category or sort changes.
    const filtersKey = `${q}|${category}|${sort}`;
    const [pager, setPager] = useState({ key: filtersKey, visible: PAGE_SIZE });
    if (pager.key !== filtersKey) {
        setPager({ key: filtersKey, visible: PAGE_SIZE });
    }
    const visibleResults = filteredResults.slice(0, pager.visible);

    const submitSearch = (event) => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get('q') || '').trim();
        setSearchParams(value ? { q: value } : {});
    };

    return (
        <div className="search-page">
            <h1>Search results</h1>

            <form className="search-page-form" role="search" onSubmit={submitSearch}>
                <label htmlFor="search-page-input" className="sr-only">Search products</label>
                <input
                    key={q}
                    id="search-page-input"
                    name="q"
                    type="search"
                    defaultValue={q}
                    placeholder="Search for upgrades..."
                />
                <button type="submit">
                    <Search size={16} aria-hidden="true" />
                    Search
                </button>
            </form>

            {!q ? (
                <p>Enter a search term to browse the catalog.</p>
            ) : (
                <>
                    <p className="search-page-count" aria-live="polite">
                        {managedLoading
                            ? 'Searching the catalog...'
                            : `${filteredResults.length} product${filteredResults.length === 1 ? '' : 's'} found for "${q}"`}
                    </p>

                    <div className="search-page-filters">
                        <label>
                            Category
                            <select value={category} onChange={(e) => setCategory(e.target.value)}>
                                <option value="all">All categories</option>
                                {categories.map(([id, title]) => (
                                    <option key={id} value={id}>{title}</option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Sort by
                            <select value={sort} onChange={(e) => setSort(e.target.value)}>
                                {SORT_OPTIONS.map((option) => (
                                    <option key={option.id} value={option.id}>{option.label}</option>
                                ))}
                            </select>
                        </label>
                    </div>

                    {filteredResults.length === 0 ? (
                        <p>No products match "{q}". Try a different search.</p>
                    ) : (
                        <>
                            <ul className="search-page-grid">
                                {visibleResults.map((result) => (
                                    <li key={result.id}>
                                        <Link
                                            to={`/category/${result.categoryType}/${result.childId}/${result.id}`}
                                            className="search-page-card"
                                        >
                                            <div className="search-page-image">
                                                <SafeImage
                                                    src={result.image}
                                                    alt={result.name}
                                                    fallbackIconSize={28}
                                                    className="w-full h-full object-cover"
                                                    width={getImageDims(result.image).width}
                                                    height={getImageDims(result.image).height}
                                                />
                                            </div>
                                            <div className="search-page-card-body">
                                                <h2>{result.name}</h2>
                                                <p className="text-zinc-400 text-sm">
                                                    {result.categoryTitle} · {result.childName}
                                                </p>
                                                <p className="search-page-price">
                                                    {Number.isSafeInteger(result.price)
                                                        ? formatMoney(createMoney(result.price))
                                                        : 'Price unavailable'}
                                                </p>
                                            </div>
                                        </Link>
                                    </li>
                                ))}
                            </ul>

                            <div className="search-page-footer">
                                <span aria-live="polite">
                                    Showing {visibleResults.length} of {filteredResults.length}
                                </span>
                                {visibleResults.length < filteredResults.length ? (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setPager((prev) => ({ ...prev, visible: prev.visible + PAGE_SIZE }))
                                        }
                                    >
                                        Load more
                                    </button>
                                ) : (
                                    <span>All {filteredResults.length} results shown.</span>
                                )}
                            </div>
                        </>
                    )}
                </>
            )}
        </div>
    );
};

export default SearchResultsPage;
