import { CalendarIcon, MapPinIcon } from './Icons';

export default function EventCard({ event, onViewDetails }) {
  const soldOut = Number(event.seatsLeft ?? 0) <= 0;

  return (
    <article className="event-card">
      <div className="event-card__media">
        <img
          src={event.image}
          alt={event.title}
          className="event-card__image"
          loading="eager"
          decoding="async"
        />
        <span className="event-card__category">{event.category}</span>
        <span className={`event-card__badge ${soldOut ? 'event-card__badge--soldout' : ''}`}>
          {soldOut ? 'Sold out' : `${event.seatsLeft} seats left`}
        </span>
      </div>

      <div className="event-card__body">
        <div className="event-card__meta">
          <span className="event-card__meta-item">
            <CalendarIcon />
            <span>{event.date}</span>
          </span>
          <span className="event-card__meta-item">
            <MapPinIcon />
            <span>{event.location}</span>
          </span>
        </div>

        <h3 className="event-card__title">{event.title}</h3>
        <p className="event-card__venue">{event.venue}</p>

        <div className="event-card__footer">
          <div className="event-card__price-group">
            <span className="event-card__price-label">Ticket</span>
            <span className="event-card__price">{event.price}</span>
          </div>

          <button
            type="button"
            className="btn btn--outline"
            onClick={() => onViewDetails(event)}
          >
            {soldOut ? 'View Details' : 'Register Now'}
          </button>
        </div>
      </div>
    </article>
  );
}
