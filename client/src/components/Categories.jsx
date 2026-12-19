export default function Categories({
  categories,
  selectedCategory,
  onSelectCategory,
  categoryCounts,
}) {
  return (
    <section id="categories" className="section categories">
      <div className="container">
        <div className="section-header">
          <div>
            <p className="eyebrow">Explore What’s Happening</p>
            <h2 className="section-title">Browse by Category</h2>
          </div>
          {selectedCategory !== 'All' && (
            <button
              type="button"
              className="btn btn--text"
              onClick={() => onSelectCategory('All')}
            >
              Show all categories
            </button>
          )}
        </div>

        <div className="categories__grid" role="list">
          {categories.map((cat, idx) => {
            const isActive = selectedCategory === cat.id;
            const count = categoryCounts[cat.id] || 0;

            return (
              <button
                key={cat.id}
                type="button"
                role="listitem"
                aria-pressed={isActive}
                onClick={() => onSelectCategory(isActive ? 'All' : cat.id)}
                className={`category-card ${isActive ? 'category-card--active' : ''}`}
              >
                <div className="category-card__top">
                  <span className="category-card__index">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="category-card__count">
                    {count} {count === 1 ? 'event' : 'events'}
                  </span>
                </div>
                <h3 className="category-card__title">{cat.label}</h3>
                <p className="category-card__subtitle">{cat.subtitle}</p>
                <span className="category-card__footer">{cat.countLabel}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
