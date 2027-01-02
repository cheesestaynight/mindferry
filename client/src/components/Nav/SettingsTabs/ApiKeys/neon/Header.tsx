type HeaderStat = {
  label: string;
  value: number | string;
  live?: boolean;
};

type HeaderProps = {
  brand: [string, string];
  subtitle: string;
  stats: HeaderStat[];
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
        {stats.map(({ label, value, live }) => (
          <div key={label} data-live={live ? 'true' : undefined}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}
