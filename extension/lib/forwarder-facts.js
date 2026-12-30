// Made by tools/import-forwarders.mjs. Don't edit by hand.
//
// What Hopcart knows about package forwarders, by route ("store country>your
// country"). Every number was read on the forwarder's own site on `checkedOn`;
// null means it isn't published there. Prices change, so the panel shows the
// date and the sources. Nobody pays to be listed. `rates` keeps the cheapest
// published service for each weight. Web addresses are text to copy, not links.

export const FACTS = {
  "US>IL": {
    "checkedOn": "2026-12-29",
    "forwarders": [
      {
        "id": "forwardme",
        "name": "Forwardme",
        "site": "www.forwardme.com",
        "addressIn": "Delaware",
        "signupFee": {
          "amount": 0,
          "currency": "USD"
        },
        "plans": [
          {
            "name": "Free",
            "monthlyFee": {
              "amount": 0,
              "currency": "USD"
            },
            "perPackageFee": {
              "amount": 0,
              "currency": "USD",
              "note": "package processing is free"
            },
            "combines": true,
            "combineFee": {
              "amount": 5,
              "currency": "USD"
            },
            "combineBaseFee": null,
            "freeStorageDays": 15,
            "storageNote": "$1.50 per package per day after that, for up to 30 days, then the package counts as abandoned."
          },
          {
            "name": "Premium",
            "monthlyFee": {
              "amount": 9.5,
              "currency": "USD"
            },
            "perPackageFee": {
              "amount": 0,
              "currency": "USD",
              "note": "package processing is free"
            },
            "combines": true,
            "combineFee": {
              "amount": 3.25,
              "currency": "USD"
            },
            "combineBaseFee": null,
            "freeStorageDays": 45,
            "storageNote": "$1.00 per package per day after that, for up to 30 days, then the package counts as abandoned."
          },
          {
            "name": "VIP",
            "monthlyFee": {
              "amount": 61.25,
              "currency": "USD"
            },
            "perPackageFee": {
              "amount": 0,
              "currency": "USD",
              "note": "package processing is free"
            },
            "combines": true,
            "combineFee": {
              "amount": 0,
              "currency": "USD"
            },
            "combineBaseFee": null,
            "freeStorageDays": 120,
            "storageNote": "$0.50 per package per day after that, for up to 30 days, then the package counts as abandoned."
          }
        ],
        "rates": [],
        "rateNote": "No shipping price to Israel is published; the site gives one in its calculator. It advertises express from $24.99 and economy from $9.99, which are starting prices, not quotes.",
        "limits": "No alcohol, tobacco, vaping devices, perishables, plants, gift cards, most knives or unprescribed medicines.",
        "unconfirmed": [
          "Shipping rates to Israel.",
          "Combining fee: the plans page says $5.00 (Free) and $3.25 (Premium); a help article says $3.25 and $2.00. The plans page is used here. It does not say if the fee is per package or per combined box."
        ],
        "sources": [
          {
            "what": "fees, storage, combining",
            "url": "www.forwardme.com/membership"
          },
          {
            "what": "storage after free days, limits",
            "url": "www.forwardme.com/terms"
          },
          {
            "what": "ships to Israel, address",
            "url": "www.forwardme.com/shipping/us-to-israel"
          },
          {
            "what": "conflicting combining fee",
            "url": "help.forwardme.com/hc/help/articles/1789766598-free-premium-and-vip-what-each-plan-includes"
          }
        ]
      },
      {
        "id": "myus",
        "name": "MyUS",
        "site": "www.myus.com",
        "addressIn": "Florida",
        "signupFee": {
          "amount": 0,
          "currency": "USD"
        },
        "plans": [
          {
            "name": "Single Package",
            "monthlyFee": {
              "amount": 0,
              "currency": "USD"
            },
            "perPackageFee": null,
            "combines": null,
            "combineFee": null,
            "combineBaseFee": null,
            "freeStorageDays": null,
            "storageNote": "Free storage time for this plan is not published on current pages."
          },
          {
            "name": "Premium",
            "monthlyFee": {
              "amount": 9.99,
              "currency": "USD"
            },
            "perPackageFee": null,
            "combines": true,
            "combineFee": {
              "amount": 0,
              "currency": "USD"
            },
            "combineBaseFee": null,
            "freeStorageDays": 30,
            "storageNote": "Premium: days 31-60 cost $1.25 a day per package ($2.00 oversized), then MyUS tries to auto-ship."
          }
        ],
        "rates": [
          {
            "maxKg": 0.453,
            "amount": 32,
            "currency": "USD",
            "service": "Aramex",
            "days": "5-8"
          },
          {
            "maxKg": 0.907,
            "amount": 37.1,
            "currency": "USD",
            "service": "FedEx Economy",
            "days": "5-9"
          },
          {
            "maxKg": 1.36,
            "amount": 43.39,
            "currency": "USD",
            "service": "FedEx Economy",
            "days": "5-9"
          },
          {
            "maxKg": 1.814,
            "amount": 49.9,
            "currency": "USD",
            "service": "Aramex",
            "days": "5-8"
          },
          {
            "maxKg": 2.267,
            "amount": 55.75,
            "currency": "USD",
            "service": "Aramex",
            "days": "5-8"
          },
          {
            "maxKg": 2.721,
            "amount": 72.97,
            "currency": "USD",
            "service": "Aramex",
            "days": "5-8"
          },
          {
            "maxKg": 3.175,
            "amount": 86.09,
            "currency": "USD",
            "service": "Aramex",
            "days": "5-8"
          },
          {
            "maxKg": 3.628,
            "amount": 96.44,
            "currency": "USD",
            "service": "FedEx Economy",
            "days": "5-9"
          },
          {
            "maxKg": 4.082,
            "amount": 100.71,
            "currency": "USD",
            "service": "FedEx Economy",
            "days": "5-9"
          },
          {
            "maxKg": 4.535,
            "amount": 106.54,
            "currency": "USD",
            "service": "FedEx Economy",
            "days": "5-9"
          }
        ],
        "rateNote": "Published rates for this route dated 29 December 2026. Charged by weight only, up to 72 in (183 cm) length + width + height. Leaves out insurance, dangerous-goods fees, customs, duties and taxes. The page does not say which membership plan the rates apply to.",
        "limits": "Over 72 in (183 cm) combined size is priced differently and adds $10 handling. MyUS says some items cannot be exported to Israel. Groceries and temperature-controlled goods are refused.",
        "unconfirmed": [
          "MyUS pages disagree on combining packages on the free plan: the membership FAQ says it is not available, the shipping FAQ says it is available for a fee without giving the amount.",
          "No per-package receiving fee is listed, but no page says there is none.",
          "Free-plan storage: only a 2017 blog post (14 days) mentions it, so it is left null.",
          "Florida comes from the MyUS facility address."
        ],
        "sources": [
          {
            "what": "rates",
            "url": "www.myus.com/where-we-ship/israel"
          },
          {
            "what": "membership fees, combining",
            "url": "www.myus.com/faq/myus-membership"
          },
          {
            "what": "storage, address",
            "url": "www.myus.com/faq/package-receiving-storage"
          },
          {
            "what": "combining, size limits",
            "url": "www.myus.com/faq/shipping-consolidation"
          },
          {
            "what": "service fees",
            "url": "www.myus.com/faq/shipping-consolidation/myus-service-costs"
          }
        ]
      },
      {
        "id": "planet-express",
        "name": "Planet Express",
        "site": "planetexpress.com",
        "addressIn": "California, Oregon, Florida",
        "signupFee": {
          "amount": 0,
          "currency": "USD"
        },
        "plans": [
          {
            "name": "Free Mailbox",
            "monthlyFee": {
              "amount": 0,
              "currency": "USD"
            },
            "perPackageFee": {
              "amount": 2,
              "currency": "USD",
              "note": "per package mailed out"
            },
            "combines": false,
            "combineFee": null,
            "combineBaseFee": null,
            "freeStorageDays": 10,
            "storageNote": "$0.01 per pound per day after that, by dimensional weight."
          },
          {
            "name": "Premium Mailbox",
            "monthlyFee": {
              "amount": 10,
              "currency": "USD"
            },
            "perPackageFee": {
              "amount": 2,
              "currency": "USD",
              "note": "per package mailed out; one free mail-out request a month"
            },
            "combines": true,
            "combineFee": {
              "amount": 2,
              "currency": "USD",
              "note": "per package combined, plus $5 per combined shipment"
            },
            "combineBaseFee": {
              "amount": 5,
              "currency": "USD",
              "note": "per combined shipment, on top of combineFee"
            },
            "freeStorageDays": 60,
            "storageNote": "$0.01 per pound per day after that, by dimensional weight. 90 free days at the Florida warehouse. A combined package gets 7 free days."
          }
        ],
        "rates": [],
        "rateNote": "No shipping price to Israel is published; the site gives one in its calculator. Its Israel guide has prices from July 2020, left out because they are too old.",
        "limits": "No tobacco, drugs or CBD, firearms or parts, perishables, plants or seeds. Alcohol has special rules.",
        "unconfirmed": [
          "Current shipping rates to Israel.",
          "Premium free storage: the pricing page and FAQ say 60 days, other Planet Express pages say 45."
        ],
        "sources": [
          {
            "what": "fees, storage, combining",
            "url": "planetexpress.com/pricing"
          },
          {
            "what": "address, sales tax",
            "url": "planetexpress.com/warehouse-overview"
          },
          {
            "what": "limits, storage",
            "url": "planetexpress.com/faq"
          },
          {
            "what": "ships to Israel, calculator",
            "url": "planetexpress.com/postage-calculator"
          },
          {
            "what": "Israel guide",
            "url": "planetexpress.com/how-to/shipping-from-the-usa-to-israel-guide"
          }
        ]
      },
      {
        "id": "shipito",
        "name": "Shipito",
        "site": "www.shipito.com/en",
        "addressIn": "California",
        "signupFee": {
          "amount": 0,
          "currency": "USD"
        },
        "plans": [
          {
            "name": "Free",
            "monthlyFee": {
              "amount": 0,
              "currency": "USD"
            },
            "perPackageFee": {
              "amount": 3.25,
              "currency": "USD",
              "note": "processing, per package"
            },
            "combines": true,
            "combineFee": {
              "amount": 5.5,
              "currency": "USD",
              "note": "per package combined"
            },
            "combineBaseFee": null,
            "freeStorageDays": 7,
            "storageNote": "An expired package costs $7 plus $1 for each extra day."
          },
          {
            "name": "Premium",
            "monthlyFee": {
              "amount": 10,
              "currency": "USD"
            },
            "perPackageFee": {
              "amount": 2.25,
              "currency": "USD",
              "note": "processing, per package"
            },
            "combines": true,
            "combineFee": {
              "amount": 3.25,
              "currency": "USD",
              "note": "per package combined"
            },
            "combineBaseFee": null,
            "freeStorageDays": 45,
            "storageNote": "An expired package costs $7 plus $1 for each extra day. Up to 60 free days on the yearly plan."
          }
        ],
        "rates": [],
        "rateNote": "No shipping price to Israel is published; the site gives one in its calculator. It only says a 1 lb package \"may cost as little as $10\", which is not a quote. Processing, duties and taxes are extra.",
        "limits": "Overweight packages add $10 or more. Lithium-battery phones can go to most countries; check Israel first.",
        "unconfirmed": [
          "Shipping rates to Israel."
        ],
        "sources": [
          {
            "what": "fees",
            "url": "www.shipito.com/en/shipito-pricing"
          },
          {
            "what": "membership price, storage",
            "url": "www.shipito.com/en/blog/shipito-free-vs-premium-membership"
          },
          {
            "what": "fees, membership",
            "url": "www.shipito.com/en/faq/package-forwarding-pricing-rates"
          },
          {
            "what": "address",
            "url": "www.shipito.com/en/help/faq/shipito-address"
          },
          {
            "what": "ships to Israel",
            "url": "www.shipito.com/en/buy-from-US-ship-to-Israel"
          }
        ]
      },
      {
        "id": "stackry",
        "name": "Stackry",
        "site": "www.stackry.com",
        "addressIn": "New Hampshire",
        "signupFee": {
          "amount": 0,
          "currency": "USD"
        },
        "plans": [
          {
            "name": "Free",
            "monthlyFee": {
              "amount": 0,
              "currency": "USD"
            },
            "perPackageFee": {
              "amount": 2,
              "currency": "USD",
              "note": "per package received"
            },
            "combines": true,
            "combineFee": {
              "amount": 3,
              "currency": "USD",
              "note": "per package combined"
            },
            "combineBaseFee": null,
            "freeStorageDays": 45,
            "storageNote": "$0.08 per pound per day after that. The FAQ says packages are disposed of or donated after 60 days."
          }
        ],
        "rates": [],
        "rateNote": "No shipping price to Israel is published; the site gives one in its calculator.",
        "limits": "No precious metals, jewelry, loose lithium batteries, alcohol, medicines, knives or gift cards. Hazardous items that are allowed cost $12.50 per type.",
        "unconfirmed": [
          "Shipping rates to Israel.",
          "The site writes the storage fee as \"$0.08 cents\"; read here as $0.08."
        ],
        "sources": [
          {
            "what": "fees, storage, combining",
            "url": "www.stackry.com/pricing"
          },
          {
            "what": "address, sales tax, storage",
            "url": "www.stackry.com/faq"
          },
          {
            "what": "ships to Israel",
            "url": "www.stackry.com/duties-and-taxes/israel"
          },
          {
            "what": "limits",
            "url": "www.stackry.com/prohibited-items"
          },
          {
            "what": "calculator",
            "url": "www.stackry.com/shipping-calculator/shipping-from-usa-to-israel"
          }
        ]
      }
    ]
  }
};
