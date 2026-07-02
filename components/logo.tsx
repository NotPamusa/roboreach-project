import Image from "next/image";

interface LogoProps {
  width?: number;
  height?: number;
  className?: string;
}

export function Logo({ width = 22, height = 22, className = "shrink-0" }: LogoProps) {
  return (
    <Image
      src="/icons/siteIconHD.png"
      alt="RoboReach Logo"
      width={width}
      height={height}
      className={className}
      style={{ width: "auto", height: "auto" }}
      priority
    />
  );
}
