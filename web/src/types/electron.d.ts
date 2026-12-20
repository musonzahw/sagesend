interface SageSendDesktopBridge {
  saveToFolder(request: {
    url: string;
    fileName: string;
  }): Promise<{ canceled: boolean; fileName?: string }>;
  saveToDownloads(request: {
    url: string;
    fileName: string;
  }): Promise<{ canceled: boolean; fileName?: string }>;
  openNetworkSettings(): Promise<boolean>;
}

interface Window {
  sagesendDesktop?: SageSendDesktopBridge;
}
