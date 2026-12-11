import { FAQ_ITEMS, HOW_TO } from '@/data/help'

export function HelpSection() {
  return (
    <section className="section wrap" id="ayuda">
      <div className="section-heading"><div><h2>Cómo comprar<span className="blue-text">.</span></h2></div></div>
      <ol className="steps-grid">
        {HOW_TO.map(([title, text], i) => (
          <li key={title} className="step-card">
            <span className="step-number" aria-hidden="true">{i + 1}</span>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
      <h3 className="faq-title">Preguntas frecuentes</h3>
      <div className="faq-list">
        {FAQ_ITEMS.map(([q, a]) => (
          <details key={q} className="faq-item">
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  )
}
