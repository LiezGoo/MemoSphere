import { CloudRain, Flame, Leaf, Sun, Target } from 'lucide-react';

export default function HeroPlanetArt({ className = '' }: { className?: string }) {
  return (
    <div className={`welcome-art ${className}`} aria-hidden="true">
      <div className="planet-orbit orbit-back orbit-a" />
      <div className="planet-orbit orbit-back orbit-b" />
      <div className="hero-planet"><span /></div>
      <div className="planet-orbit orbit-front orbit-a" />
      <div className="planet-orbit orbit-front orbit-b" />
      <i className="satellite satellite-one" />
      <i className="satellite satellite-two" />
      <i className="satellite satellite-three" />
      <span className="mood-orb mood-sun"><Sun /></span>
      <span className="mood-orb mood-cloud"><CloudRain /></span>
      <span className="mood-orb mood-leaf"><Leaf /></span>
      <span className="mood-orb mood-flame"><Flame /></span>
      <span className="mood-orb mood-target"><Target /></span>
    </div>
  );
}
