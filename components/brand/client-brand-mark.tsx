import Image from "next/image";
import { CircleDollarSign } from "lucide-react";
import { clientConfig } from "@/lib/client-config";

export function ClientBrandMark({ size = 22 }: { size?: number }) {
  if (clientConfig.logoPath) {
    return <Image src={clientConfig.logoPath} alt={`${clientConfig.name} logo`} width={size} height={size} />;
  }
  return <CircleDollarSign aria-hidden="true" size={size} />;
}
