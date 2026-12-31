import React, { useState } from 'react';
import { Bluetooth, Printer, Repeat, FileSpreadsheet } from 'lucide-react';
import { InventoryItem, Sale } from '../../../types';
import { ReceiptByteBuilder, serializeSaleToReceiptBytes } from '../../../ReceiptByteBuilder';
import { formatCurrency } from '../../../utils/localePreferences';

export interface HardwarePosSettingsCardProps {
  currency?: string;
  triggerNotification?: (msg: string) => void;
  addLog?: (msg: string) => void;
  accentHex?: string;
}

export const HardwarePosSettingsCard: React.FC<HardwarePosSettingsCardProps> = ({
  currency = 'USD',
  triggerNotification,
  addLog,
  accentHex = '#a855f7',
}) => {
  const [isCardReaderSettingsOpen, setIsCardReaderSettingsOpen] = useState(false);
  const [isThermalPrinterSettingsOpen, setIsThermalPrinterSettingsOpen] = useState(false);
  const [enable3rdPartyReaders, setEnable3rdPartyReaders] = useState(true);
  const [enableNativeNFC, setEnableNativeNFC] = useState(true);
  const [isScanningReaders, setIsScanningReaders] = useState(false);
  const [scannedDevices] = useState<
    Array<{
      id: string;
      name: string;
      type: 'Bluetooth' | 'NFC' | 'USB';
      manufacturer: 'Square' | 'Zettle' | 'Native';
      status: 'available' | 'connected';
    }>
  >([
    { id: 'sq-1', name: 'Square Reader 382A', type: 'Bluetooth', manufacturer: 'Square', status: 'available' },
    { id: 'zt-9', name: 'Zettle Terminal Pro', type: 'Bluetooth', manufacturer: 'Zettle', status: 'available' },
  ]);
  const [connectedDeviceId, setConnectedDeviceId] = useState<string | null>(null);
  const [lastPrintedBytes, setLastPrintedBytes] = useState<Uint8Array | null>(null);
  const [lastPrintedText, setLastPrintedText] = useState<string>('');

  const handleToggle3rdParty = () => {
    const next = !enable3rdPartyReaders;
    setEnable3rdPartyReaders(next);
    triggerNotification?.(
      next
        ? 'Enabled external 3rd-party readers (Square, Zettle)'
        : 'Disabled external 3rd-party reader integration'
    );
    addLog?.(`Settings: set 3rd-party reader integration status to ${next}`);
  };

  const handleToggleNativeNFC = () => {
    const next = !enableNativeNFC;
    setEnableNativeNFC(next);
    triggerNotification?.(
      next
        ? 'Enabled native device NFC Tap-to-Pay reader'
        : 'Disabled native device NFC reader'
    );
    addLog?.(`Settings: set native device NFC sensor standby to ${next}`);
  };

  const startScanningDevices = () => {
    if (!enable3rdPartyReaders) {
      triggerNotification?.('Please enable external 3rd party readers first.');
      return;
    }
    setIsScanningReaders(true);
    triggerNotification?.('Scanning local Bluetooth / USB / audio ports for reader terminals...');
    addLog?.('Card readers scan triggered on Bluetooth protocols...');

    setTimeout(() => {
      setIsScanningReaders(false);
      triggerNotification?.('Scan complete. Found 2 active readers.');
    }, 1500);
  };

  const connectDevice = (id: string, name: string) => {
    setConnectedDeviceId(id);
    triggerNotification?.(`Connected successfully to ${name}!`);
    addLog?.(`Card reader ${name} (ID: ${id}) calibrated for live checkout.`);
  };

  const triggerFeedTestStrip = () => {
    const builder = new ReceiptByteBuilder();
    builder
      .alignCenter()
      .textDoubleBoth()
      .line('NEXUS TEST SLIP')
      .textNormalSize()
      .line('================================')
      .alignLeft()
      .line('ENGINE STATUS: ONLINE')
      .line('EMULATED WIDTH: 80MM (32 COL)')
      .line(`TIMESTAMP: ${new Date().toLocaleTimeString()}`)
      .feed(1)
      .alignCenter()
      .textDoubleHeight()
      .line('* RECEIPT ENGINE COLD RUN *')
      .textNormalSize()
      .feed(2)
      .line('GS V 66 00 [PAPER CUT RUN]')
      .cutPaper();

    setLastPrintedBytes(builder.getBytes());
    setLastPrintedText(
      `[INIT: ESC @]\n[ALIGN: CENTER]\n[SIZE: DOUBLE-BOTH]\nNEXUS TEST SLIP\n[SIZE: NORMAL]\n================================\n[ALIGN: LEFT]\nENGINE STATUS: ONLINE\nEMULATED WIDTH: 80MM (32 COL)\nTIMESTAMP: ${new Date().toLocaleTimeString()}\n\n[ALIGN: CENTER]\n[SIZE: DOUBLE-HEIGHT]\n* RECEIPT ENGINE COLD RUN *\n[SIZE: NORMAL]\n\nGS V 66 00 [PAPER CUT RUN]\n[PAPER CUT]`
    );
    triggerNotification?.('Offline ESC/POS byte sequence flushed to preview register.');
    addLog?.('[PRINTER FEED] Successfully flushed simulated raw ESC/POS feed bytes.');
  };

  const triggerTestSaleReceipt = () => {
    const sampleSale: Sale = {
      id: 'tx-88390',
      amount: 145.0,
      item_name: 'Multiple',
      quantity: 5,
      item_type: 'Multiple',
      payment_method: 'CASH',
      created_at: new Date().toISOString(),
      cart_items: [
        { name: 'Original Core Hoodie', variantName: 'L', quantity: 2, price: 35.0 },
        { name: 'Traditional Hardcore Tee', variantName: 'M', quantity: 3, price: 25.0 },
      ],
    };

    const sampleItems: InventoryItem[] = [
      { id: 'i1', name: 'Original Core Hoodie', table_stock: 40, van_stock: 12, price: 35.0, status: 'Healthy', item_type: 'Merch' },
      { id: 'i2', name: 'Traditional Hardcore Tee', table_stock: 25, van_stock: 5, price: 25.0, status: 'Healthy', item_type: 'Merch' },
    ];

    setLastPrintedBytes(serializeSaleToReceiptBytes(sampleSale, 'Nexus Headliners Co.', sampleItems));
    setLastPrintedText(`[INIT ESC @]
[ALIGN CENTER]
[SIZE DOUBLE BOTH]
NEXUS HEADLINERS CO.
[SIZE NORMAL]
================================
[ALIGN CENTER]
** OFFICIAL MERCHANDISE SLIP **
[ALIGN LEFT]

TRANSACTION ID: TX-88390
DATE: ${new Date().toLocaleString()}
PAYMENT METHOD: CASH
--------------------------------

2x Original Core Hoodie [L]    ${formatCurrency(70, currency)}
3x Traditional Hardcore Tee [M] ${formatCurrency(75, currency)}

--------------------------------
[ALIGN RIGHT]
[SIZE DOUBLE HEIGHT]
TOTAL ITEMS: 5
TOTAL PAID: ${formatCurrency(145, currency)}
[SIZE NORMAL]


[ALIGN CENTER]
THANK YOU FOR SUPPORTING LIVE MUSIC!
Powered by NEXUS CORE
[PAPER CUT]`);
    triggerNotification?.('Generated sample merchandise sales slip ESC/POS payload.');
    addLog?.('[PRINTER SALE] Successfully compiled sample sale payload to ESC/POS binary format.');
  };

  return (
    <div className="space-y-4">
      {/* Bluetooth Card Readers */}
      <div className="bg-[#0d0d11] border border-zinc-800/80 rounded-xl p-4 space-y-4">
        <div className="w-full flex items-center justify-between text-left gap-3">
          <h4 className="text-xs font-mono text-zinc-200 uppercase tracking-wider flex items-center gap-2 font-semibold">
            <Bluetooth className="w-4 h-4 shrink-0" style={{ color: accentHex }} />
            <span>Bluetooth Card Readers Calibration</span>
          </h4>
          <button
            type="button"
            onClick={() => setIsCardReaderSettingsOpen((prev) => !prev)}
            className="text-[11px] font-mono hover:underline cursor-pointer shrink-0"
            style={{ color: accentHex }}
          >
            {isCardReaderSettingsOpen ? 'Hide Controls' : 'Calibrate / Setup'}
          </button>
        </div>

        {isCardReaderSettingsOpen && (
          <div className="space-y-4 pt-3 border-t border-zinc-800/70">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="bg-[#070709] border border-zinc-800/80 p-3 rounded-xl flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-semibold text-zinc-100 block">
                    3rd Party Integrations
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    Enable Square &amp; Zettle frameworks
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={enable3rdPartyReaders}
                  onChange={handleToggle3rdParty}
                  className="w-4 h-4 rounded cursor-pointer"
                  style={{ accentColor: accentHex }}
                />
              </label>

              <label className="bg-[#070709] border border-zinc-800/80 p-3 rounded-xl flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-semibold text-zinc-100 block">
                    Native Tap-To-Pay NFC
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    Access device contactless sensor
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={enableNativeNFC}
                  onChange={handleToggleNativeNFC}
                  className="w-4 h-4 rounded cursor-pointer"
                  style={{ accentColor: accentHex }}
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                  Available Scanning Ports
                </span>
                <button
                  type="button"
                  onClick={startScanningDevices}
                  disabled={isScanningReaders}
                  className="px-3 py-1.5 rounded-lg text-[10px] font-mono uppercase font-bold tracking-wider text-zinc-950 transition disabled:bg-zinc-800 disabled:text-zinc-500 cursor-pointer"
                  style={isScanningReaders ? undefined : { backgroundColor: accentHex }}
                >
                  {isScanningReaders ? 'Scanning...' : 'Scan Bluetooth Devices'}
                </button>
              </div>

              <div className="space-y-1.5">
                {scannedDevices.map((dev, dIdx) => (
                  <div
                    key={dev.id ? `scan-dev-${dev.id}-${dIdx}` : `scan-dev-${dIdx}`}
                    className="bg-[#070709] border border-zinc-800/80 p-2.5 rounded-lg flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Bluetooth className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span className="font-medium text-zinc-200 truncate">
                        {dev.name} ({dev.manufacturer})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => connectDevice(dev.id, dev.name)}
                      className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold uppercase cursor-pointer shrink-0 border transition ${
                        connectedDeviceId === dev.id
                          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                          : 'bg-[#111116] border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      {connectedDeviceId === dev.id ? 'Connected' : 'Connect'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ESC/POS Thermal Receipt Printer */}
      <div className="bg-[#0d0d11] border border-zinc-800/80 rounded-xl p-4 space-y-4">
        <div className="w-full flex items-center justify-between text-left gap-3">
          <h4 className="text-xs font-mono text-zinc-200 uppercase tracking-wider flex items-center gap-2 font-semibold">
            <Printer className="w-4 h-4 shrink-0" style={{ color: accentHex }} />
            <span>ESC/POS Thermal Receipt Printer</span>
          </h4>
          <button
            type="button"
            onClick={() => setIsThermalPrinterSettingsOpen((prev) => !prev)}
            className="text-[11px] font-mono hover:underline cursor-pointer shrink-0"
            style={{ color: accentHex }}
          >
            {isThermalPrinterSettingsOpen ? 'Hide Controls' : 'Open Settings'}
          </button>
        </div>

        {isThermalPrinterSettingsOpen && (
          <div className="space-y-4 pt-3 border-t border-zinc-800/70">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={triggerFeedTestStrip}
                className="py-2.5 px-3 bg-[#070709] border border-zinc-800/80 hover:border-zinc-700 text-[11px] font-mono text-zinc-200 uppercase tracking-wider font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Repeat className="w-3.5 h-3.5" style={{ color: accentHex }} />
                <span>Feed Test Strip</span>
              </button>
              <button
                type="button"
                onClick={triggerTestSaleReceipt}
                className="py-2.5 px-3 bg-[#070709] border border-zinc-800/80 hover:border-zinc-700 text-[11px] font-mono text-zinc-200 uppercase tracking-wider font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" style={{ color: accentHex }} />
                <span>Print Sample Sale</span>
              </button>
            </div>

            {lastPrintedBytes && (
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                  <span>Binary Buffer Outbound Frame</span>
                  <span>{lastPrintedBytes.length} bytes</span>
                </div>
                <div className="p-3 bg-[#070709] rounded-xl border border-zinc-800/80 text-[10px] font-mono text-zinc-300 break-all leading-relaxed">
                  {Array.from(lastPrintedBytes.slice(0, 100))
                    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
                    .join(' ')}
                  {lastPrintedBytes.length > 100 && ' ...'}
                </div>
              </div>
            )}

            {lastPrintedText && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block">
                  Thermal Slip Preview
                </span>
                <div className="p-5 bg-white text-black font-mono text-[10px] rounded-xl shadow-xl max-w-sm mx-auto leading-relaxed overflow-x-auto border border-zinc-300 whitespace-pre">
                  {lastPrintedText}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default HardwarePosSettingsCard;
