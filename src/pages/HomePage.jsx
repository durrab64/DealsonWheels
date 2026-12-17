import React from 'react';
import Hero from '../components/Hero';
import CategorySection from '../components/CategorySection';
import BuySell from '../components/BuySell';

import { getCategory } from '../data/catalogRepository';

const CATEGORY_KEYS = ['exterior', 'interior', 'tech'];

/**
 * Read a category without letting malformed provider data crash the page.
 * Returns null when the category is missing, throws, or has no products.
 */
const readCategory = (type) => {
  try {
    const category = getCategory(type);
    if (!category || !Array.isArray(category.items) || category.items.length === 0) {
      return null;
    }
    return category;
  } catch {
    return null;
  }
};

const HomePage = () => {
  // Category-dependent sections are omitted when there is no usable data;
  // Hero and BuySell always render.
  const sections = CATEGORY_KEYS
    .map((type) => ({ type, category: readCategory(type) }))
    .filter(({ category }) => category !== null);

  return (
    <>
      <Hero />
      {sections.map(({ type, category }) => (
        <div id={type} key={type}>
          <CategorySection
            title={category.title || type}
            items={category.items}
            id={type}
            type={type}
          />
        </div>
      ))}
      <BuySell />
    </>
  );
};

export default HomePage;
