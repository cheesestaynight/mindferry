type HeaderProps = {
  brand: [string, string];
  subtitle: string;
  stats: Array<{ label: string; value: number | string }>;
};

export default function Header({ brand, subtitle, stats }: HeaderProps) {
  return (
    <header className="nd-header">
      <div>
        <h2 className="nd-brand">
          {brand[0]} <span aria-hidden="true">/</span> {brand[1]}
        </h2>
        <p className="nd-sub">{subtitle}</p>
      </div>
      <dl className="nd-stats">
        {stats.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}
