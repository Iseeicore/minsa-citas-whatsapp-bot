import Landing from "@/app/components/Landing";
import SandboxWidgetDemo from "@/app/components/SandboxWidgetDemo";
import { PortalVerificacion } from "@/app/components/verificacion-web/PortalVerificacion";

type LandingWithChatProps = { loginUrl: string | undefined; imageMaxBytes: number; chatEnabled: boolean; verificationEnabled?: boolean };

export default function LandingWithChat({ loginUrl, imageMaxBytes, chatEnabled, verificationEnabled = false }: LandingWithChatProps) {
  const landing = <Landing loginUrl={loginUrl} chatEnabled={chatEnabled} />;
  const content = chatEnabled ? <SandboxWidgetDemo imageMaxBytes={imageMaxBytes}>{landing}</SandboxWidgetDemo> : landing;
  return verificationEnabled ? (
    <>
      {content}
      <PortalVerificacion />
    </>
  ) : (
    content
  );
}
