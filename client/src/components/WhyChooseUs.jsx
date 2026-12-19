import { PillarIcon } from './Icons';

export default function WhyChooseUs({ pillars }) {
  return (
    <section id="about" className="section why-choose">
      <div className="container">
        <div className="why-choose__intro">
          <div>
            <p className="eyebrow">The Gatherly Standard</p>
            <h2 className="section-title">
              Thoughtful infrastructure for memorable rooms.
            </h2>
          </div>
          <p className="why-choose__lead">
            We partner directly with independent hosts, cultural institutions, and
            studio practitioners so every booking feels personal, reliable, and
            unhurried.
          </p>
        </div>

        <div className="why-choose__grid">
          {pillars.map((pillar) => (
            <article key={pillar.key} className="pillar-card">
              <div className="pillar-card__head">
                <span className="pillar-card__number">{pillar.number}</span>
                <span className="pillar-card__icon">
                  <PillarIcon type={pillar.key} />
                </span>
              </div>
              <h3 className="pillar-card__title">{pillar.title}</h3>
              <p className="pillar-card__description">{pillar.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
