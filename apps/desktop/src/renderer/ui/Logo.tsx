import {
  AppWindow,
  Car,
  Clapperboard,
  Cloud,
  Droplet,
  Dumbbell,
  Flame,
  GraduationCap,
  HandHeart,
  HeartPulse,
  House,
  Landmark,
  type LucideIcon,
  MapPin,
  Music,
  Newspaper,
  PiggyBank,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  TrainFront,
  Utensils,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Commitment } from '../../core/commitments/build.ts';
import type {
  Colour,
  Icon,
  LogoPick,
  ShownLogo,
} from '../../core/commitments/logos.ts';
import { initials, PALETTE } from '../../present/palette.ts';
import { isStill } from '../hooks/preferences.ts';
import { useKeybindings } from '../hooks/useKeybindings.ts';
import { useBoard, useDeskActions } from '../state/desk.tsx';
import { PencilIcon } from './Icons.tsx';
import styles from './Logo.module.css';

const DRAWN: Record<Icon, LucideIcon> = {
  power: Zap,
  gas: Flame,
  water: Droplet,
  internet: Wifi,
  phone: Smartphone,
  insurance: ShieldCheck,
  home: House,
  council: Landmark,
  bank: PiggyBank,
  car: Car,
  transport: TrainFront,
  health: HeartPulse,
  fitness: Dumbbell,
  music: Music,
  video: Clapperboard,
  news: Newspaper,
  software: AppWindow,
  storage: Cloud,
  tracker: MapPin,
  food: Utensils,
  education: GraduationCap,
  charity: HandHeart,
  shopping: ShoppingBag,
  tools: Wrench,
};

const GLYPH = { row: 14, panel: 20, page: 22 } as const;
export type LogoSize = keyof typeof GLYPH;

const NONE: ShownLogo = { colour: 'slate', mark: null, found: null };
const ARRIVE = { duration: 240, easing: 'cubic-bezier(.2, .9, .25, 1)' };

export function Logo({
  c,
  size,
  style,
}: {
  c: Commitment;
  size: LogoSize;
  style?: CSSProperties;
}) {
  const board = useBoard();
  const { colour, mark } = board.logos[c.id] ?? NONE;
  return (
    <Tile
      company={c.company}
      colour={colour}
      icon={mark?.type === 'icon' ? mark.icon : null}
      size={size}
      style={style}
    />
  );
}

function Tile({
  company,
  colour,
  icon,
  size,
  style,
}: {
  company: string;
  colour: Colour;
  icon: Icon | null;
  size: LogoSize;
  style?: CSSProperties;
}) {
  const Drawn = icon && DRAWN[icon];
  const tile = useRef<HTMLSpanElement>(null);
  const was = useRef(icon);
  useLayoutEffect(() => {
    if (was.current === icon) return;
    was.current = icon;
    if (!isStill())
      tile
        .current!.querySelector('svg')
        ?.animate(
          { opacity: [0, 1], transform: ['scale(.8)', 'none'] },
          ARRIVE,
        );
  }, [icon]);
  return (
    <span
      ref={tile}
      className={styles.logo}
      data-size={size}
      data-colour={colour}
      data-icon={icon ?? undefined}
      style={{ ...style, '--who': PALETTE[colour] } as CSSProperties}
    >
      {Drawn ? (
        <Drawn size={GLYPH[size]} strokeWidth={2.25} />
      ) : (
        initials(company)
      )}
    </span>
  );
}

export function EditableLogo({
  c,
  size,
  style,
}: {
  c: Commitment;
  size: LogoSize;
  style: CSSProperties;
}) {
  const board = useBoard();
  const { mark } = useDeskActions();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const logo = board.logos[c.id] ?? NONE;

  useKeybindings(
    'overlay',
    (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        return true;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return true;
      return false;
    },
    open,
  );

  useEffect(() => {
    if (!open) return;
    const onPress = (e: MouseEvent) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target))
        setOpen(false);
    };
    addEventListener('mousedown', onPress);
    return () => removeEventListener('mousedown', onPress);
  }, [open]);

  const option = (pick: LogoPick, icon: Icon | null, label: string) => {
    const current =
      pick === 'found'
        ? logo.mark?.type === 'icon'
        : logo.mark?.type !== 'icon';
    return (
      <button
        type="button"
        className={styles.option}
        role="menuitemradio"
        aria-checked={current}
        disabled={pick === 'found' && icon === null}
        onClick={() => {
          mark(c, pick);
          setOpen(false);
        }}
      >
        <Tile company={c.company} colour={logo.colour} icon={icon} size="row" />
        <span className={styles.optionText}>
          {label}
          <small>
            {pick === 'found' && icon === null
              ? 'None fits yet'
              : current
                ? 'In use'
                : 'Use this'}
          </small>
        </span>
      </button>
    );
  };

  return (
    <span
      className={styles.change}
      ref={ref}
      data-size={size}
      data-open={open}
      style={style}
    >
      <button
        type="button"
        className={styles.trigger}
        aria-label={`Change the logo of ${c.company}`}
        title="Change logo"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Logo c={c} size={size} />
        <i className={styles.pencil}>
          <PencilIcon />
        </i>
      </button>
      {open && (
        <div className={styles.picker} role="menu" aria-label="Logo">
          {option('found', logo.found, 'Found for you')}
          {option('initials', null, 'Initials')}
        </div>
      )}
    </span>
  );
}
