# WebFS Studio - Embedded Web File System & Firmware Generator

![Application](https://img.shields.io/badge/Application-WebFS%20Generator-1F6FEB)
![Targets](https://img.shields.io/badge/Targets-6%20Embedded%20Profiles-green)
![Frontend](https://img.shields.io/badge/Frontend-React%2019-61DAFB)
![Language](https://img.shields.io/badge/Language-TypeScript-3178C6)
![Output](https://img.shields.io/badge/Output-C%20%2F%20C%2B%2B-00599C)
![License](https://img.shields.io/badge/License-MIT-yellow)

A browser-based development tool that converts **HTML, CSS, JavaScript, images, fonts, and other web assets** into embedded C sources for microcontroller projects.

WebFS Studio analyzes the imported files, recommends a compatible embedded target, discovers API calls, validates common hardware limitations, and creates a target-aware ZIP package containing the required WebFS sources, firmware starter code, integration scaffolding, manifests, and documentation.

All conversion and package generation take place locally inside the browser. Imported project files are not uploaded to an application server.

The generated files must still be compiled with the real target toolchain and verified on the actual hardware before they are treated as production firmware.

![WebFS Studio multi-board workflow](./public/og-multiboard.png)

---

## Project Overview

Web interfaces used in embedded systems are normally converted into C arrays before they can be stored in microcontroller Flash memory.

This process becomes more complicated when a project contains multiple HTML pages, stylesheets, JavaScript files, images, REST API calls, SSI tags, CGI commands, or platform-specific hardware requirements.

WebFS Studio combines these operations into a single browser-based workflow.

The application can:

* Import individual web files or a complete project folder
* Detect the actual web root and entry page
* Separate web assets from development and build files
* Convert text and binary files into deterministic hexadecimal C byte arrays
* Preserve URL paths, MIME types, file sizes, and original binary content
* Recommend a firmware target from real project evidence
* Generate target-specific source code or safe integration scaffolding
* Detect API calls and compare them with the selected hardware features
* Recognize legacy STM32 LwIP HTTPD projects using SSI and CGI
* Download the complete generated package as a ZIP archive

The hexadecimal output produced by WebFS Studio is a C byte representation of the imported files. It is **not an Intel HEX firmware image**.

---

## Main Features

* Browser-based and completely local file conversion
* File, folder, drag-and-drop, and pasted HTML import
* UTF-8-safe and binary-safe C array generation
* Automatic web-root and entry-page detection
* Automatic embedded target recommendation
* Manual target-selection override
* Six embedded platform profiles
* Deterministic file names and output content
* URL path, MIME type, byte length, and lookup-table generation
* Static `fetch('/api/...')` discovery in HTML and JavaScript
* Built-in LED, button, motor, temperature, relay, and servo support
* Custom digital, analog, PWM, and driver-hook channels
* GPIO conflict, reserved-pin, input-only, and PWM validation
* Target-specific Flash-budget validation
* Legacy STM32 LwIP SSI and CGI project detection
* Native multi-file LwIP `fsdata.c` generation
* NUCLEO-F756ZG LED and button board preset
* Safe weak HAL hooks for unknown hardware
* API contract and integration-document generation
* ZIP package creation directly inside the browser
* Responsive Turkish-language user interface
* Automated build and generator regression tests

---

## Supported Target Platforms

| Target Platform              | Framework / Network                     | Generated Support       | WebFS Storage             |
| ---------------------------- | --------------------------------------- | ----------------------- | ------------------------- |
| Arduino ESP32                | Arduino ESP32 Core 3.x / Wi-Fi          | Source generator        | ESP32 `PROGMEM`          |
| Arduino Mega 2560 + W5500    | Arduino AVR Core / W5500 Ethernet       | Experimental source     | AVR `PROGMEM`            |
| STM32duino Nucleo + W5500    | STM32duino / W5500 Ethernet             | Experimental source     | Memory-mapped Flash       |
| STM32Cube + LwIP             | STM32Cube HAL / Ethernet PHY / LwIP     | Integration scaffold    | Native `fsdata.c`         |
| ESP-IDF                      | ESP-IDF / `esp_netif` / HTTP server    | Integration scaffold    | Read-only data            |
| Generic C / HAL              | C11 / user-provided network and HAL     | Portable scaffold       | Target-defined storage    |

### Source Generator

Creates target-specific starter firmware source. The generated project still requires board selection, network credentials, compilation, and hardware verification.

### Experimental Source

Creates platform-specific firmware for a wider board family. The exact board variant, library version, pin mapping, memory use, and electrical connections must be checked manually.

### Integration Scaffold

Creates WebFS resources, API contracts, route descriptions, and target binding points. The real network lifecycle, clock configuration, pinmux, drivers, and vendor HAL remain part of the target project.

### Portable Scaffold

Creates C11 interfaces and safe weak functions without assuming a specific microcontroller, board, operating system, or network stack.

---

## Platform Profiles

### Arduino ESP32

The Arduino ESP32 profile uses a classic ESP32-WROOM development-board pin model.

It provides:

* Built-in Wi-Fi connection code
* Arduino `WebServer` integration
* WebFS assets stored in `PROGMEM`
* Configurable GPIO and PWM features
* A conservative 1 MiB WebFS preflight budget

GPIO 6â€“11 are treated as internal Flash pins, and GPIO 34â€“39 are treated as input-only pins. Strapping, UART, Flash, and PSRAM pins must still be verified for the exact ESP32 module.

### Arduino Mega 2560 + W5500

The Mega 2560 profile assumes:

| Function                       | Default Pin |
| ------------------------------ | ----------- |
| W5500 chip select              | D10         |
| SPI                            | D50â€“D53     |
| Ethernet Shield microSD select | D4          |

The profile applies a conservative 48 KiB WebFS limit because the Mega 2560 has limited Flash and SRAM. AVR `PROGMEM` data is read using `pgm_read_byte()`.

### STM32duino Nucleo + W5500

This profile uses a conservative Nucleo-64 Arduino-header layout and reserves D10â€“D13 for the W5500 connection.

PWM availability and pin mapping must be verified against the selected board's STM32duino `PeripheralPins` definitions.

### STM32Cube + LwIP

This profile creates native LwIP HTTPD resources and integration files.

The existing CubeMX project must provide:

* Clock configuration
* GPIO and peripheral pinmux
* Ethernet PHY and network interface
* LwIP initialization
* Linker and memory layout
* Bare-metal or RTOS network processing

### ESP-IDF

The ESP-IDF profile creates portable hardware hooks and an HTTP adapter scaffold.

The target project must provide the Wi-Fi or Ethernet lifecycle, `esp_netif`, `esp_http_server`, GPIO drivers, and a suitable partition table.

### Generic C / HAL

The Generic HAL profile is the safe fallback when the board cannot be identified.

It produces portable WebFS tables, route descriptions, and weak hardware hooks without driving an unknown GPIO.

---

## Software and Technologies

| Technology                 | Purpose                                                        |
| -------------------------- | -------------------------------------------------------------- |
| TypeScript 5.9             | Import analysis, validation, and source generation             |
| React 19                   | Browser-based user interface and application state             |
| Vinext                     | React application framework and Worker-compatible build        |
| Vite 8                     | Development server and production build                        |
| Tailwind CSS 4 toolchain   | Styling pipeline                                               |
| Cloudflare Workers runtime | Hosted application request handling                            |
| HTML                       | Imported embedded web-interface structure                      |
| CSS                        | Imported web-interface styling                                 |
| JavaScript                 | Imported browser logic and API discovery                       |
| C / C++                    | Generated embedded resources and firmware integration          |
| JSON                       | Generated API contracts, target manifests, and metadata        |
| LwIP HTTPD                 | Native STM32 embedded HTTP file-system integration             |
| Node.js test runner        | Automated rendering, import, and generator regression tests    |

---

## System Architecture

```mermaid
flowchart TD
    A["Web files or project folder"] --> B["Local browser importer"]
    B --> C["Target and API analysis"]
    C --> D["Validation and WebFS generation"]
    D --> E["Target-specific ZIP package"]
    E --> F["Embedded toolchain and hardware"]
```

The complete project flow is:

```text
HTML / CSS / JavaScript / binary assets
                    â†“
         Safe local project import
                    â†“
     Target and API contract detection
                    â†“
       C arrays or native LwIP fsdata
                    â†“
 Firmware source / HAL scaffold / manifests
                    â†“
          Downloadable ZIP package
                    â†“
       Target toolchain and real hardware
```

---

## How It Works

### 1. Import the Web Project

The user can:

* Select a complete folder
* Add individual files
* Drag files into the application
* Paste HTML directly into the interface

Selecting a folder replaces the current project. Adding files updates an existing asset with the same URL path or adds a new asset without breaking the other project references.

Pasted HTML is stored as:

```text
/index.html
```

### 2. Detect the Project Structure

WebFS Studio searches for entry files such as:

```text
index.html
index.htm
index.shtml
index.shtm
index.ssi
```

It identifies the preferred web root and excludes development-only files such as source code, tests, package-manager files, build configuration, copied LwIP sources, and stale generated data.

### 3. Recommend a Target

The application checks:

1. Legacy LwIP project and board contracts
2. Explicit target markers in source files
3. Framework evidence in source files
4. Framework evidence in web assets
5. Generic C / HAL as the safe fallback

Manual mode can override the recommendation.

### 4. Configure Hardware and APIs

The user selects the required hardware features, GPIO pins, sensor type, and optional custom routes.

WebFS Studio compares the requested configuration with the selected target profile before generation.

### 5. Generate and Download

The application generates the WebFS resources, firmware or HAL integration sources, JSON contracts, and package-specific README files.

The complete result is downloaded as a ZIP archive without sending the project to a server.

---

## Embedded Web File System

For most targets, WebFS Studio generates:

```text
webfs_generated.h
webfs_generated.c
ENTEGRASYON.md
```

Each embedded file record contains:

* URL path
* MIME type
* Pointer to the file data
* Original byte length

The generated lookup function:

* Redirects an empty or root request to the detected entry page
* Matches the requested URL path
* Ignores query strings and URL fragments during path comparison
* Returns the matching file data and MIME type

The general process is:

```text
Web assets â†’ hexadecimal C arrays â†’ WebFS table â†’ target firmware
```

Text and binary files are handled using their exact bytes. Images, fonts, PDFs, WebAssembly, and other binary assets are not decoded as text.

---

## Hardware and API Functions

### Built-In Features

| Feature              | Generated Behavior                                                              | API Route                 |
| -------------------- | ------------------------------------------------------------------------------- | ------------------------- |
| Status               | Returns the current state of enabled hardware                                   | `GET /api/status`         |
| LED                  | Digital output and on/off state                                                  | `PUT /api/led`            |
| Physical button      | 30 ms debounce, press counter, and reset                                         | `POST /api/button/reset`   |
| DC motor             | PWM speed, direction control, safe startup, dead time, and 5-second watchdog    | `PUT /api/motor`          |
| Temperature sensor   | Cached LM35, DHT22, or DS18B20 measurement and validity state                   | `GET /api/temperature`    |
| Relay                | Controlled digital output with a safe off startup state                         | `PUT /api/relay`          |
| Servo                | Constrained 0â€“180 degree position control                                       | `PUT /api/servo`          |

### Custom Channels

Custom API routes can be created as:

* Digital output
* PWM output
* Digital input
* Analog input
* Custom driver hook

Custom paths are normalized under:

```text
/api/
```

Complex I2C, SPI, UART, or vendor-specific devices use weak custom hooks because safe hardware code cannot be generated without knowing the exact device and driver.

### API Discovery

WebFS Studio scans text, JavaScript, and JSON assets for static calls such as:

```javascript
fetch('/api/led', {
  method: 'PUT'
});
```

Supported detected methods are:

* GET
* POST
* PUT
* PATCH
* DELETE

If an API call does not match an enabled hardware feature, it remains visible in the generated contract and receives a safe unimplemented hook instead of being silently connected to a GPIO.

---

## Generated Package Contents

### Arduino Source Targets

Depending on the selected target, the package includes one of the following:

```text
firmware_arduino_esp32.ino
firmware_arduino_mega_w5500.ino
firmware_stm32duino_w5500.ino
```

It also includes:

```text
webfs_generated.h
webfs_generated.c
ENTEGRASYON.md
api_contract.json
FIRMWARE_README.md
```

### STM32Cube, ESP-IDF, and Generic HAL

Portable scaffold packages can include:

```text
device_portable_hal.h
device_portable_hal.c
target_http_adapter.c
target_api_contract.json
TARGET_README.md
api_contract.json
FIRMWARE_README.md
```

### Native STM32Cube + LwIP

The native LwIP package contains:

```text
fsdata.c
webfs_lwip.h
webfs_lwip.c
webfs_board.h
webfs_board.c
lwipopts_webfs.h
webfs_lwip_manifest.json
STM32_LWIP_README.md
```

---

## Legacy STM32Cube and LwIP Support

WebFS Studio can import an older LwIP HTTPD project containing a web folder such as:

```text
http/fs/
```

It can recognize copied or generated files such as:

```text
httpd.c
httpd_structs.h
fs.c
fsdata.c
generate_fsdata.py
generate_fsdata.pl
generate_fsdata.ps1
```

These development files are excluded from the web package. The current web assets are then used to generate a new deterministic `fsdata.c`.

### SSI Detection

The following SSI formats are supported:

```html
<!--#count-->
```

```javascript
/*#count*/
```

### CGI Detection

WebFS Studio detects static `.cgi?...` requests in:

* HTML links
* Forms and form actions
* JavaScript `fetch()` calls
* XMLHttpRequest `.open()` calls

The classic LwIP CGI table only handles GET query parameters. If a POST request to a `.cgi` path is found, the application displays a warning because a custom LwIP POST callback must be added manually.

---

## NUCLEO-F756ZG Board Preset

The dedicated NUCLEO-F756ZG adapter is generated only when the complete board and API contract is found in the imported web project.

Required evidence:

* `NUCLEO-F756ZG` board marker
* PB0, PB7, PB14, and PC13 pin references
* `count`, `green`, `blue`, and `red` SSI tags
* `/led.cgi?cmd=...` CGI requests
* All supported LED commands

### Hardware Mapping

| Function          | Pin  |
| ----------------- | ---- |
| Green LED â€” LD1   | PB0  |
| Blue LED â€” LD2    | PB7  |
| Red LED â€” LD3     | PB14 |
| User button â€” B1  | PC13 |

### Supported CGI Commands

| Function   | ON Command   | OFF Command   |
| ---------- | ------------ | ------------- |
| Green LED  | `green_on`   | `green_off`   |
| Blue LED   | `blue_on`    | `blue_off`    |
| Red LED    | `red_on`     | `red_off`     |
| All LEDs   | `all_on`     | `all_off`     |

The generated board adapter:

* Starts all LEDs in the off state
* Counts B1 button presses
* Applies 30 ms software debounce
* Compiles only when `STM32F756xx` is defined
* Produces a compile-time error for an incompatible MCU

If the complete contract is not detected, WebFS Studio creates safe weak board hooks that do not drive any GPIO.

---

## STM32 LwIP Integration

Add the following generated files to the target project:

```text
fsdata.c
webfs_lwip.c
webfs_lwip.h
webfs_board.c
webfs_board.h
lwipopts_webfs.h
```

Include `lwipopts_webfs.h` near the end of the project's `lwipopts.h`.

Initialize the WebFS HTTP server after LwIP:

```c
MX_LWIP_Init();
webfs_lwip_start();
```

For a bare-metal project, continuously process LwIP and the board adapter:

```c
while (1)
{
    MX_LWIP_Process();
    webfs_lwip_poll();
}
```

`fsdata.c` is included by LwIP's `fs.c` through:

```c
#define HTTPD_FSDATA_FILE "fsdata.c"
```

Do not also compile `fsdata.c` as a separate C translation unit. Doing so can create duplicate-symbol or build errors.

---

## Import Rules and Project Limits

### Supported File Types

Built-in MIME detection supports:

* HTML, HTM, SHTML, SHTM, and SSI
* CSS
* JavaScript and MJS
* JSON
* SVG, PNG, JPEG, GIF, WebP, AVIF, BMP, and ICO
* WOFF, WOFF2, TTF, and OTF fonts
* TXT, CSV, and XML
* PDF
* WebAssembly
* Gzip files

Unknown file extensions use:

```text
application/octet-stream
```

### Project Limits

| Limit                                  | Maximum Value |
| -------------------------------------- | ------------- |
| Source files inspected per selection  | 2,000 files   |
| Source data inspected per selection   | 50 MiB        |
| Web assets in the generated package   | 200 files     |
| Total embedded web-asset data         | 2 MiB         |

A target profile may apply a smaller conservative Flash limit.

### Validation

The application checks for:

* Unsafe, empty, or parent-traversal file paths
* Control characters in paths
* Missing or ambiguous entry pages
* Duplicate URL paths
* Invalid target pin numbers
* Reserved network or board pins
* Output functions assigned to input-only pins
* Invalid PWM selections
* Multiple features using the same pin
* Duplicate API route mappings
* Duplicate custom-channel names
* Target-specific Flash-budget overflow
* Unsupported legacy CGI POST requests

---

## Getting Started

### 1. Clone or Download the Repository

Clone the repository using its GitHub URL or download it as a ZIP archive.

Then open a terminal in the project folder.

### 2. Install the Dependencies

Node.js 22.13.0 or newer is required.

```bash
npm ci
```

### 3. Start the Development Server

```bash
npm run dev
```

Open the local address printed by the development server.

### 4. Import a Web Project

1. Select a complete web folder, add individual files, or paste HTML.
2. Review the detected entry page and target recommendation.
3. Switch to manual target selection if required.
4. Enable the required hardware features.
5. Verify the GPIO pins and generated API routes.

### 5. Generate the Package

Press the package-generation button and download the target-specific ZIP archive.

### 6. Integrate with the Target Project

Follow the generated `FIRMWARE_README.md`, `TARGET_README.md`, or `STM32_LWIP_README.md` file.

Compile the result using the real board toolchain and verify it on the actual hardware.

---

## Development Commands

| Command          | Description                                                   |
| ---------------- | ------------------------------------------------------------- |
| `npm run dev`    | Starts the Vinext development server                          |
| `npm run build`  | Creates the Worker-compatible production build                |
| `npm run start`  | Starts the built application                                  |
| `npm test`       | Builds the project and runs all automated tests               |
| `npm run lint`   | Runs ESLint and ignores generated build directories           |

The production build is written to:

```text
dist/
```

The Worker entry point is:

```text
dist/server/index.js
```

---

## Automated Tests

The test suite verifies:

* Server-rendered application content and metadata
* All six target-platform profiles
* Automatic target recommendation
* Generic HAL safe fallback
* ESP32 source generation
* W5500 source generation
* Portable HAL scaffold generation
* Motor, temperature, and unresolved-route safety behavior
* Folder replacement and additive file updates
* Legacy LwIP web-root isolation
* SSI and CGI discovery
* NUCLEO-F756ZG board detection
* Safe import diagnostics
* Deterministic and binary-safe LwIP `fsdata.c` generation
* Complete package generation for every target

Run the complete test suite with:

```bash
npm test
```

---

## Important Project Files

```text
app/
â”œâ”€â”€ page.tsx
â”œâ”€â”€ globals.css
â”œâ”€â”€ layout.tsx
â”œâ”€â”€ project-import.ts
â”œâ”€â”€ target-recommendation.ts
â”œâ”€â”€ platforms.ts
â”œâ”€â”€ firmware.ts
â”œâ”€â”€ portable-firmware.ts
â””â”€â”€ lwip-fsdata.ts

build/
â””â”€â”€ sites-vite-plugin.ts

public/
â””â”€â”€ og-multiboard.png

tests/
â””â”€â”€ rendered-html.test.mjs

worker/
â””â”€â”€ index.ts

.openai/
â””â”€â”€ hosting.json

vite.config.ts
package.json
package-lock.json
```

### `page.tsx`

Contains the main browser workflow, project state, generic WebFS generation, ZIP creation, hardware configuration, and user interface.

### `project-import.ts`

Handles safe paths, MIME types, web-root selection, entry-page detection, development-file exclusion, SSI discovery, CGI discovery, and legacy-board recognition.

### `target-recommendation.ts`

Analyzes explicit target markers and framework evidence to select the safest matching target.

### `platforms.ts`

Defines the six target profiles, support levels, memory models, reserved pins, PWM pins, Flash budgets, and platform notes.

### `firmware.ts`

Discovers REST API calls, defines the built-in hardware contract, and generates Arduino ESP32 source and package metadata.

### `portable-firmware.ts`

Generates Arduino W5500 firmware and portable STM32Cube, ESP-IDF, and Generic HAL integration scaffolds.

### `lwip-fsdata.ts`

Generates native LwIP `fsdata.c`, SSI and CGI handlers, LwIP configuration, board adapters, manifests, and integration documentation.

### `worker/index.ts`

Provides the Cloudflare Worker-compatible Vinext request entry point.

### `rendered-html.test.mjs`

Contains the application rendering, importer, target-selection, firmware-generator, and LwIP regression tests.

---

## Privacy and Safety

The selected project files remain inside the browser during conversion.

The generated source includes several defensive behaviors:

* Unsafe file paths are rejected
* Binary files are preserved byte for byte
* Unknown hardware is not driven automatically
* API request bodies are limited to 512 bytes in target-specific source emitters
* Motor PWM is disabled before changing direction
* Motor output stops after five seconds without a new command
* Relays and LEDs use defined startup states
* Invalid temperature readings are reported as unavailable
* Unmapped API routes remain explicit instead of being connected to random GPIO

The generated HTTP APIs are intended as local-network development starters.

They do not automatically provide:

* Authentication
* Authorization
* TLS
* Rate limiting
* Electrical isolation
* Current protection
* A hardware emergency stop

Motors, relays, and other high-current devices must use a suitable driver and an independent power stage. They must never be connected directly to a microcontroller GPIO.

---

## Troubleshooting

### The project folder is rejected

* Make sure the folder contains a supported `index.*` entry page.
* Select only the real web project when multiple web roots are present.
* Remove duplicate files that resolve to the same URL path.
* Check the file-count and total-size limits.

### Package generation is disabled

* Review the validation messages shown in the interface.
* Check for duplicated GPIO assignments.
* Confirm that a reserved pin is not being used.
* Verify that PWM functions use a supported PWM pin.
* Reduce the web-package size if the target Flash budget is exceeded.

### The wrong target is recommended

Automatic detection only uses explicit source and project evidence.

Switch to manual target selection or add a supported `webfs-target` marker to the project.

### The generated firmware does not compile

* Confirm that the selected board and framework versions match the generated profile.
* Install the libraries listed in the generated package README.
* Complete the required network, pinmux, clock, timer, ADC, and HAL configuration.
* Verify that the target project uses the correct C or C++ compiler.

### The STM32 LwIP project has duplicate symbols

Make sure that `fsdata.c` is included by LwIP's `fs.c` and is not also compiled as an independent source file.

### A detected API route returns an unimplemented response

Map the route to a built-in feature, create a custom channel, or override the generated weak handler with the real device driver.

---

## Possible Future Improvements

* Additional verified board presets
* User-defined reusable platform profiles
* More embedded HTTP server adapters
* Optional asset compression
* Authentication templates for generated APIs
* WebSocket and Server-Sent Events support
* Firmware compile checks for selected targets
* Additional language options for the user interface
* Exportable and importable hardware configurations
* Expanded automated tests with real target toolchains

---

## License

This project is available under the [MIT License](LICENSE).

---

## Author

Developed by [EnesciV2](https://github.com/EnesciV2) as a browser-based embedded WebFS and multi-target firmware generation project.
